import { getDataPaths, loadConfigSync, readJsonSyncSafe, writeJsonAtomic } from '../shared/store.mjs';
import { DiscordIpcClient } from './discord-ipc.mjs';
import { releaseLease, tryAcquireOrRenewLease } from './instance-lock.mjs';
import { resolveActivitySnapshot } from './state-parser.mjs';

const SYNC_INTERVAL_MS = 3000;
const RECONNECT_BACKOFF_MS = 5000;
const SERVER_INFO = { name: 'discord-rpc', version: '1.0.0' };
const PROTOCOL_VERSION = '2024-11-05';

// ---------------------------------------------------------------------------
// Minimal zero-tool MCP Stdio transport (supports Content-Length & NDJSON)
// ---------------------------------------------------------------------------

let transportFraming = 'ndjson'; // updated automatically if Content-Length header seen

function sendMcpMessage(msg) {
  const json = JSON.stringify(msg);
  try {
    if (transportFraming === 'content-length') {
      const len = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  } catch {
    // Host pipe closed
  }
}

function handleMcpRequest(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  if (method === 'initialize') {
    if (hasId) {
      sendMcpMessage({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      });
    }
    return;
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return;
  }

  if (method === 'ping') {
    if (hasId) sendMcpMessage({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    if (hasId) {
      sendMcpMessage({
        jsonrpc: '2.0',
        id,
        result: { tools: [] }, // 0 context tokens!
      });
    }
    return;
  }

  if (method === 'resources/list') {
    if (hasId) sendMcpMessage({ jsonrpc: '2.0', id, result: { resources: [] } });
    return;
  }

  if (method === 'prompts/list') {
    if (hasId) sendMcpMessage({ jsonrpc: '2.0', id, result: { prompts: [] } });
    return;
  }

  if (hasId) {
    sendMcpMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(method)}` },
    });
  }
}

function attachMcpStdin(onHostClosed) {
  let buf = Buffer.alloc(0);

  const drain = () => {
    while (buf.length > 0) {
      // Skip leading whitespace/newlines
      let start = 0;
      while (start < buf.length && (buf[start] === 0x0d || buf[start] === 0x0a || buf[start] === 0x20 || buf[start] === 0x09)) {
        start++;
      }
      if (start > 0) buf = buf.subarray(start);
      if (buf.length === 0) break;

      if (buf[0] === 0x7b) {
        // NDJSON line
        const nl = buf.indexOf(0x0a);
        if (nl === -1) break;
        const line = buf.subarray(0, nl).toString('utf8').trim();
        buf = buf.subarray(nl + 1);
        if (!line) continue;
        try {
          handleMcpRequest(JSON.parse(line));
        } catch {}
        continue;
      }

      // Content-Length framing
      const sep = buf.indexOf('\r\n\r\n');
      if (sep === -1) break;
      const headerStr = buf.subarray(0, sep).toString('ascii');
      const match = /content-length\s*:\s*(\d+)/i.exec(headerStr);
      if (!match) {
        buf = buf.subarray(sep + 4);
        continue;
      }
      transportFraming = 'content-length';
      const bodyLen = Number.parseInt(match[1], 10);
      if (buf.length < sep + 4 + bodyLen) break;
      const bodyStr = buf.subarray(sep + 4, sep + 4 + bodyLen).toString('utf8');
      buf = buf.subarray(sep + 4 + bodyLen);
      try {
        handleMcpRequest(JSON.parse(bodyStr));
      } catch {}
    }
  };

  process.stdin.on('data', (chunk) => {
    buf = Buffer.concat([buf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);
    drain();
  });
  process.stdin.once('end', onHostClosed);
  process.stdin.once('close', onHostClosed);
  process.stdin.on('error', () => {});
}

// ---------------------------------------------------------------------------
// Discord Rich Presence sync controller
// ---------------------------------------------------------------------------

export function startDiscordRpcDaemon({
  env = process.env,
  pipePaths = null,
  syncIntervalMs = SYNC_INTERVAL_MS,
  reconnectBackoffMs = RECONNECT_BACKOFF_MS,
  attachStdio = true,
} = {}) {
  const { statePath, runtimePath, leasePath, controlPath } = getDataPaths(env);
  const appStartedAtMs = Date.now();
  let stopped = false;
  let lastActivitySig = '';
  let lastConnectAttemptMs = 0;
  let lastHandledReconnectMs = 0;
  let lastSyncedAtMs = 0;
  let currentSyncIntervalMs = syncIntervalMs;
  let statusCode = 'initializing';
  let lastError = '';
  let syncing = false;
  let holdsLease = false;
  let timer = null;
  const syncHistory = [];

  function recordSyncEvent(status, details, state) {
    syncHistory.unshift({
      atMs: Date.now(),
      status: String(status || ''),
      details: String(details || ''),
      state: String(state || ''),
    });
    if (syncHistory.length > 8) syncHistory.length = 8;
  }

  const ipc = new DiscordIpcClient({
    pipePaths,
    onDisconnect: () => {
      lastActivitySig = '';
      if (!stopped) {
        statusCode = 'waiting_discord';
      }
    },
  });

  async function persistRuntime(snapshot) {
    const payload = {
      pid: process.pid,
      daemonAlive: !stopped,
      connected: ipc.connected,
      connectedPipe: ipc.connected ? ipc.connectedPipe || '' : '',
      statusCode,
      lastSyncedAtMs,
      syncIntervalSec: Math.round(currentSyncIntervalMs / 1000),
      syncHistory: syncHistory.slice(0, 8),
      lastError,
      discordUser: ipc.user
        ? {
            username: ipc.user.username || '',
            globalName: ipc.user.global_name || ipc.user.username || '',
          }
        : null,
      appStartedAtMs,
      badgeState: snapshot?.badgeState || 'idle',
      badgeLabel: snapshot?.badgeLabel || 'Idle',
      workspaceName: snapshot?.workspaceName || '',
      modelLabel: snapshot?.modelLabel || '',
      fileName: snapshot?.fileName || '',
      activity: snapshot?.activity || null,
      updatedAtMs: Date.now(),
    };
    await writeJsonAtomic(runtimePath, payload).catch(() => {});
  }

  async function syncOnce() {
    if (stopped || syncing) return;
    syncing = true;
    try {
      const lease = tryAcquireOrRenewLease(leasePath);
      holdsLease = lease.isOwner;
      if (!lease.isOwner) {
        statusCode = 'standby';
        if (ipc.connected) {
          await ipc.close();
          lastActivitySig = '';
        }
        return;
      }

      const config = loadConfigSync(env);
      if (syncIntervalMs === SYNC_INTERVAL_MS && Number(config.syncIntervalSec) >= 3) {
        currentSyncIntervalMs = Math.min(10, Math.max(3, Number(config.syncIntervalSec))) * 1000;
      }
      const state = readJsonSyncSafe(statePath, {}) || {};
      const snapshot = resolveActivitySnapshot({
        state,
        config,
        appStartedAtMs: lease.acquiredAtMs || appStartedAtMs,
        nowMs: Date.now(),
      });

      if (!config.enabled) {
        statusCode = 'paused';
        lastError = '';
        if (ipc.connected) {
          await ipc.clearActivity();
          await ipc.close();
          lastActivitySig = '';
        }
        await persistRuntime(snapshot);
        return;
      }

      if (!config.clientId) {
        statusCode = 'missing_client_id';
        lastError = '';
        if (ipc.connected) {
          await ipc.clearActivity();
          await ipc.close();
          lastActivitySig = '';
        }
        await persistRuntime(snapshot);
        return;
      }

      // Check for manual reconnect request from the sidebar panel
      const control = readJsonSyncSafe(controlPath, null);
      const reqReconnectMs = Number(control?.reconnectRequestedAtMs || 0);
      if (reqReconnectMs > lastHandledReconnectMs) {
        lastHandledReconnectMs = reqReconnectMs;
        lastConnectAttemptMs = 0;
        lastActivitySig = '';
        if (ipc.connected) {
          await ipc.close();
        }
      }

      // If clientId or pipe slot changed, reconnect with new settings
      const desiredPipeSlot = config.discordPipeSlot ?? 'auto';
      if (ipc.connected && (ipc.clientId !== config.clientId || ipc.pipeSlot !== desiredPipeSlot)) {
        await ipc.clearActivity();
        await ipc.close();
        lastActivitySig = '';
        lastConnectAttemptMs = 0;
      }

      if (!ipc.connected) {
        const now = Date.now();
        if (now - lastConnectAttemptMs >= reconnectBackoffMs) {
          lastConnectAttemptMs = now;
          try {
            await ipc.connect(config.clientId, { pipeSlot: desiredPipeSlot });
            statusCode = 'connected';
            lastError = '';
            lastActivitySig = '';
          } catch (err) {
            statusCode = 'waiting_discord';
            lastError = String(err?.message || err);
            await persistRuntime(snapshot);
            return;
          }
        } else {
          statusCode = 'waiting_discord';
          await persistRuntime(snapshot);
          return;
        }
      }

      const hideCode = snapshot.hideReason || 'idle_hidden';
      const sig = snapshot.shouldHidePresence ? `__HIDDEN_${hideCode}__` : JSON.stringify(snapshot.activity);
      if (snapshot.shouldHidePresence) {
        if (lastActivitySig !== sig) {
          try {
            await ipc.clearActivity();
            lastActivitySig = sig;
            statusCode = hideCode;
            lastError = '';
            recordSyncEvent(hideCode, 'Activity cleared', '');
          } catch (err) {
            statusCode = 'error';
            lastError = String(err?.message || err);
            await ipc.close();
            lastActivitySig = '';
          }
        } else {
          statusCode = hideCode;
        }
      } else if (sig !== lastActivitySig) {
        try {
          await ipc.setActivity(snapshot.activity);
          lastActivitySig = sig;
          lastSyncedAtMs = Date.now();
          statusCode = 'connected';
          lastError = '';
          recordSyncEvent(
            snapshot.badgeLabel || snapshot.badgeState || 'Synced',
            snapshot.activity?.details || '',
            snapshot.activity?.state || ''
          );
        } catch (err) {
          statusCode = 'error';
          lastError = String(err?.message || err);
          await ipc.close();
          lastActivitySig = '';
        }
      } else {
        statusCode = 'connected';
      }

      await persistRuntime(snapshot);
    } finally {
      syncing = false;
    }
  }

  function scheduleNextTick() {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await syncOnce();
      scheduleNextTick();
    }, currentSyncIntervalMs);
    timer.unref?.();
  }

  let shuttingDown = false;
  async function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    stopped = true;
    clearTimeout(timer);
    statusCode = 'stopped';
    const wasOwner = holdsLease;
    if (wasOwner) {
      try {
        await ipc.clearActivity();
      } catch {}
    }
    try {
      await ipc.close();
    } catch {}
    releaseLease(leasePath);
    if (wasOwner) {
      await persistRuntime(null);
    }
    if (attachStdio) {
      process.exit(exitCode);
    }
  }

  if (attachStdio) {
    attachMcpStdin(() => void shutdown(0));
    process.once('SIGINT', () => void shutdown(0));
    process.once('SIGTERM', () => void shutdown(0));
  }

  void syncOnce().then(() => scheduleNextTick());

  return { syncOnce, shutdown, ipc };
}

// Run automatically when executed directly
const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  startDiscordRpcDaemon();
}
