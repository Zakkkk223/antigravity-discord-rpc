import { randomUUID } from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const OP_HANDSHAKE = 0;
export const OP_FRAME = 1;
export const OP_CLOSE = 2;
export const OP_PING = 3;
export const OP_PONG = 4;

export function encodeFrame(op, payload) {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(jsonBuf.length, 4);
  return Buffer.concat([header, jsonBuf]);
}

export function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const op = buffer.readInt32LE(offset);
    const len = buffer.readInt32LE(offset + 4);
    if (len < 0 || len > 4 * 1024 * 1024) {
      throw new Error(`Invalid Discord IPC frame length: ${len}`);
    }
    if (offset + 8 + len > buffer.length) break;
    const rawJson = buffer.subarray(offset + 8, offset + 8 + len).toString('utf8');
    let data = null;
    try {
      data = JSON.parse(rawJson);
    } catch {
      data = { raw: rawJson };
    }
    frames.push({ op, data });
    offset += 8 + len;
  }
  return { frames, remainder: buffer.subarray(offset) };
}

export function getDefaultIpcPipePaths(platform = process.platform, env = process.env, pipeSlot = 'auto') {
  const slots =
    typeof pipeSlot === 'number' && Number.isInteger(pipeSlot) && pipeSlot >= 0 && pipeSlot <= 9
      ? [pipeSlot]
      : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const pipes = [];
  if (platform === 'win32') {
    for (const i of slots) {
      pipes.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    }
    return pipes;
  }
  const baseDirs = [
    env.XDG_RUNTIME_DIR,
    env.TMPDIR,
    env.TMP,
    env.TEMP,
    os.tmpdir(),
    '/tmp',
  ].filter(Boolean);
  const seen = new Set();
  for (const dir of baseDirs) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    for (const i of slots) {
      pipes.push(path.join(dir, `discord-ipc-${i}`));
    }
  }
  return pipes;
}

function connectSinglePipe(pipePath, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(pipePath);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error(`Timeout connecting to ${pipePath}`));
    }, timeoutMs);
    timer.unref?.();

    const onConnect = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('error', onError);
      resolve(socket);
    };
    const onError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      reject(err);
    };

    socket.once('connect', onConnect);
    socket.once('error', onError);
  });
}

export class DiscordIpcClient {
  constructor({ pipePaths = null, onDisconnect = null } = {}) {
    this.pipePaths = pipePaths;
    this.onDisconnect = onDisconnect;
    this.socket = null;
    this.clientId = '';
    this.connected = false;
    this.connectedPipe = '';
    this.pipeSlot = 'auto';
    this.user = null;
    this._recvBuf = Buffer.alloc(0);
    this._pending = new Map();
    this._readyResolver = null;
  }

  async connect(clientId, { timeoutMs = 4000, pipeSlot = 'auto' } = {}) {
    const cleanId = String(clientId || '').trim();
    if (!cleanId) {
      throw new Error('Missing Discord Application ID (clientId)');
    }
    if (
      this.connected &&
      this.clientId === cleanId &&
      this.pipeSlot === pipeSlot &&
      this.socket &&
      !this.socket.destroyed
    ) {
      return { user: this.user };
    }
    await this.close();

    const candidates = Array.isArray(this.pipePaths) && this.pipePaths.length > 0
      ? this.pipePaths
      : getDefaultIpcPipePaths(process.platform, process.env, pipeSlot);

    let sock = null;
    let matchedPipe = '';
    let lastErr = null;
    for (const pipePath of candidates) {
      try {
        sock = await connectSinglePipe(pipePath, Math.min(timeoutMs, 1500));
        matchedPipe = pipePath;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!sock) {
      throw new Error(
        `Discord Desktop IPC not found (${lastErr?.code || lastErr?.message || 'not running'})`
      );
    }

    this.socket = sock;
    this.clientId = cleanId;
    this.pipeSlot = pipeSlot;
    this.connectedPipe = matchedPipe;
    this._recvBuf = Buffer.alloc(0);

    const readyPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._readyResolver = null;
        reject(new Error('Discord IPC handshake timed out'));
      }, timeoutMs);
      timer.unref?.();
      this._readyResolver = {
        resolve: (val) => {
          clearTimeout(timer);
          this._readyResolver = null;
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          this._readyResolver = null;
          reject(err);
        },
      };
    });

    sock.on('data', (chunk) => this._handleData(chunk));
    sock.on('error', (err) => this._handleClose(err));
    sock.on('close', () => this._handleClose(null));

    sock.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: cleanId }));

    try {
      const user = await readyPromise;
      this.connected = true;
      this.user = user;
      return { user };
    } catch (err) {
      await this.close();
      throw err;
    }
  }

  _handleData(chunk) {
    this._recvBuf = Buffer.concat([this._recvBuf, chunk]);
    let decoded;
    try {
      decoded = decodeFrames(this._recvBuf);
    } catch (err) {
      this._handleClose(err);
      return;
    }
    this._recvBuf = decoded.remainder;

    for (const frame of decoded.frames) {
      if (frame.op === OP_PING) {
        try {
          this.socket?.write(encodeFrame(OP_PONG, frame.data || {}));
        } catch {}
        continue;
      }
      if (frame.op === OP_CLOSE) {
        const msg = frame.data?.message || `Discord IPC closed (code ${frame.data?.code ?? 'unknown'})`;
        this._handleClose(new Error(msg));
        continue;
      }
      const msg = frame.data || {};
      if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
        const u = msg.data?.user || null;
        this._readyResolver?.resolve(u);
        continue;
      }
      if (msg.evt === 'ERROR' && this._readyResolver && !msg.nonce) {
        this._readyResolver.reject(new Error(msg.data?.message || 'Discord IPC error'));
        continue;
      }
      if (msg.nonce && this._pending.has(msg.nonce)) {
        const p = this._pending.get(msg.nonce);
        this._pending.delete(msg.nonce);
        if (msg.evt === 'ERROR') {
          p.reject(new Error(msg.data?.message || 'Discord RPC command failed'));
        } else {
          p.resolve(msg.data ?? true);
        }
      }
    }
  }

  _handleClose(err) {
    const wasConnected = this.connected;
    this.connected = false;
    this.user = null;
    if (this._readyResolver) {
      this._readyResolver.reject(err || new Error('Discord IPC connection closed'));
    }
    for (const [, p] of this._pending) {
      p.reject(err || new Error('Discord IPC disconnected'));
    }
    this._pending.clear();
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.socket = null;
    if (wasConnected && typeof this.onDisconnect === 'function') {
      this.onDisconnect(err);
    }
  }

  sendCommand(cmd, args, { timeoutMs = 3000 } = {}) {
    if (!this.connected || !this.socket || this.socket.destroyed) {
      return Promise.reject(new Error('Discord IPC not connected'));
    }
    const nonce = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(nonce);
        reject(new Error(`Discord IPC ${cmd} timed out`));
      }, timeoutMs);
      timer.unref?.();

      this._pending.set(nonce, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      try {
        this.socket.write(encodeFrame(OP_FRAME, { cmd, args, nonce }));
      } catch (err) {
        clearTimeout(timer);
        this._pending.delete(nonce);
        reject(err);
      }
    });
  }

  setActivity(activity) {
    return this.sendCommand('SET_ACTIVITY', {
      pid: process.pid,
      activity,
    });
  }

  clearActivity() {
    if (!this.connected || !this.socket || this.socket.destroyed) {
      return Promise.resolve(false);
    }
    return this.sendCommand(
      'SET_ACTIVITY',
      {
        pid: process.pid,
        activity: null,
      },
      { timeoutMs: 800 }
    ).catch(() => false);
  }

  async close() {
    const sock = this.socket;
    this.connected = false;
    this.user = null;
    this.socket = null;
    for (const [, p] of this._pending) {
      p.reject(new Error('Discord IPC closed'));
    }
    this._pending.clear();
    if (sock && !sock.destroyed) {
      sock.removeAllListeners();
      sock.destroy();
    }
  }
}
