import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DiscordIpcClient,
  OP_FRAME,
  OP_HANDSHAKE,
  decodeFrames,
  encodeFrame,
  getDefaultIpcPipePaths,
} from '../scripts/discord-ipc.mjs';
import {
  classifyFileRole,
  classifyTerminalIntent,
  detectLanguageFromFileName,
  detectSlashCommandMode,
  extractModelEffort,
  formatCachePercent,
  formatContextTokens,
  formatDisplayFileName,
  formatModelName,
  formatSessionStats,
  isSensitiveFileName,
  isWithinQuietHours,
  isWorkspaceBlacklisted,
  readTranscriptTailSignals,
  renderStatusTemplate,
  resolveActivitySnapshot,
  resolveWorkspaceAlias,
  resolveWorkspacePreset,
} from '../scripts/state-parser.mjs';
import { detectWorkspaceTechStack } from '../scripts/stack-detector.mjs';
import {
  buildRepoFileUrl,
  normalizeGitRemoteUrl,
  parseGitHead,
  readWorkspaceGitInfo,
  sanitizeButtonUrl,
} from '../scripts/git-info.mjs';
import { releaseLease, tryAcquireOrRenewLease } from '../scripts/instance-lock.mjs';
import {
  checkForPluginUpdate,
  isNewerVersion,
  parseGitHubRepoSlug,
} from '../scripts/update-checker.mjs';
import {
  DEFAULT_CLIENT_ID,
  DEFAULT_CONFIG,
  importConfig,
  loadConfigSync,
  resetConfig,
  saveConfigPatch,
} from '../shared/store.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(TEST_DIR, '..');

function makeMockPipePath(label) {
  const id = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (process.platform === 'win32') {
    return `\\\\?\\pipe\\agy-discord-rpc-test-${label}-${id}`;
  }
  return path.join(os.tmpdir(), `agy-discord-rpc-test-${label}-${id}.sock`);
}

function startMockDiscordIpcServer(pipePath) {
  const received = [];
  const server = net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const { frames, remainder } = decodeFrames(buf);
      buf = remainder;
      for (const frame of frames) {
        received.push(frame);
        if (frame.op === OP_HANDSHAKE) {
          socket.write(
            encodeFrame(OP_FRAME, {
              cmd: 'DISPATCH',
              evt: 'READY',
              data: {
                v: 1,
                user: { id: '123456', username: 'tester', global_name: 'Tester' },
              },
            })
          );
        } else if (frame.op === OP_FRAME && frame.data?.cmd === 'SET_ACTIVITY') {
          socket.write(
            encodeFrame(OP_FRAME, {
              cmd: 'SET_ACTIVITY',
              nonce: frame.data.nonce,
              data: frame.data.args?.activity || null,
            })
          );
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipePath, () => {
      resolve({
        received,
        close: () =>
          new Promise((res) => {
            server.close(() => res());
          }),
      });
    });
  });
}

test('Discord IPC frame encode/decode handles partial chunks and multiple frames', () => {
  const f1 = encodeFrame(OP_HANDSHAKE, { v: 1, client_id: '123456789012345678' });
  const f2 = encodeFrame(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: 42 } });
  const combined = Buffer.concat([f1, f2]);

  // Split right inside the second frame
  const partA = combined.subarray(0, f1.length + 10);
  const partB = combined.subarray(f1.length + 10);

  const first = decodeFrames(partA);
  assert.equal(first.frames.length, 1);
  assert.equal(first.frames[0].op, OP_HANDSHAKE);
  assert.equal(first.frames[0].data.client_id, '123456789012345678');

  const second = decodeFrames(Buffer.concat([first.remainder, partB]));
  assert.equal(second.frames.length, 1);
  assert.equal(second.frames[0].op, OP_FRAME);
  assert.equal(second.frames[0].data.cmd, 'SET_ACTIVITY');
  assert.equal(second.remainder.length, 0);
});

test('DiscordIpcClient connects to mock pipe, sets activity, and clears cleanly', async () => {
  const pipePath = makeMockPipePath('ipc');
  const mock = await startMockDiscordIpcServer(pipePath);
  const client = new DiscordIpcClient({ pipePaths: [pipePath] });

  try {
    const res = await client.connect('123456789012345678');
    assert.equal(client.connected, true);
    assert.equal(res.user.username, 'tester');

    await client.setActivity({ details: 'Editing app.ts', state: 'Workspace: demo' });
    await client.clearActivity();

    assert.equal(mock.received.length, 3);
    assert.equal(mock.received[0].op, OP_HANDSHAKE);
    assert.equal(mock.received[1].data.args.activity.details, 'Editing app.ts');
    assert.equal(mock.received[2].data.args.activity, null);
  } finally {
    await client.close();
    await mock.close();
  }
});

test('state-parser formats models, applies Workspace/File/Model toggles, and classifies all 4 states', async () => {
  assert.equal(formatModelName('gemini-4-neon-xhigh'), 'Gemini 4 Neon');
  assert.equal(formatModelName('gemini-4-hydrogen-tiered'), 'Gemini 4 Hydrogen');
  assert.equal(formatModelName('claude-sonnet-4-5-high'), 'Claude Sonnet 4 5');
  assert.equal(formatModelName('auto'), '');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-parser-'));
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  const nowIso = new Date().toISOString();

  try {
    // 1. Working / editing file
    await fs.writeFile(
      transcriptPath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-neon-xhigh',
        tool_calls: [{ name: 'edit_file', args: { Path: '"C:\\\\dev\\\\my-app\\\\src\\\\App.tsx"' } }],
      }) + '\n',
      'utf8'
    );

    const baseState = {
      hookEventName: 'PreInvocation',
      workspacePaths: ['C:\\dev\\my-app'],
      transcriptPath,
      updatedAtMs: Date.now(),
    };

    const allOn = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true, showFileName: true, showModel: true, logoVariant: 'color', iconMode: 'composite' },
      appStartedAtMs: 1_700_000_000_000,
    });
    assert.equal(allOn.badgeState, 'working');
    assert.equal(allOn.logoVariant, 'color');
    assert.equal(allOn.activity.details, 'Editing App.tsx');
    assert.equal(allOn.activity.state, 'Workspace: my-app · Gemini 4 Neon');
    assert.equal(allOn.activity.assets.large_image, 'agy_color_working');
    assert.equal(allOn.activity.timestamps.start, 1_700_000_000);

    // Toggle off Workspace, File Name, and Model + switch to white logo + split mode
    const allOff = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: false, showFileName: false, showModel: false, logoVariant: 'white', iconMode: 'split' },
      appStartedAtMs: 1_700_000_000_000,
    });
    assert.equal(allOff.activity.details, 'Editing TypeScript');
    assert.equal(allOff.activity.state, 'Coding in Antigravity');
    assert.equal(allOff.activity.assets.large_image, 'agy_white_original');
    assert.equal(allOff.activity.assets.small_image, 'badge_working');

    // 2. Waiting state (ask_question) + dark/light-squircle logo
    await fs.writeFile(
      transcriptPath,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-neon-xhigh',
        tool_calls: [{ name: 'ask_question', args: {} }],
      }) + '\n',
      'utf8'
    );
    const waiting = resolveActivitySnapshot({
      state: { ...baseState, hookEventName: 'Stop', fullyIdle: true },
      config: { showWorkspace: true, showFileName: true, showModel: true, logoVariant: 'dark', iconMode: 'composite' },
    });
    assert.equal(waiting.badgeState, 'waiting');
    assert.equal(waiting.activity.assets.large_image, 'agy_dark_waiting');

    // 3. Blocked state (Stop with ERROR)
    const blocked = resolveActivitySnapshot({
      state: {
        ...baseState,
        hookEventName: 'Stop',
        terminationReason: 'ERROR',
        error: 'Command failed',
        fullyIdle: true,
      },
      config: { showWorkspace: true, showFileName: true, showModel: false, logoVariant: 'color', iconMode: 'composite' },
      transcriptSignals: { model: 'gemini-4-neon-xhigh', lastToolCall: null, lastToolErrored: true, lastEventAtMs: Date.now() },
    });
    assert.equal(blocked.badgeState, 'blocked');
    assert.equal(blocked.activity.state, 'Workspace: my-app');
    assert.equal(blocked.activity.assets.large_image, 'agy_color_blocked');

    // 4. Idle state
    const idle = resolveActivitySnapshot({
      state: { ...baseState, hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', fullyIdle: true },
      config: { showWorkspace: false, showFileName: true, showModel: true, logoVariant: 'white', iconMode: 'composite' },
      transcriptSignals: { model: 'gemini-4-neon-xhigh', lastToolCall: null, lastToolErrored: false, lastEventAtMs: Date.now() },
    });
    assert.equal(idle.badgeState, 'idle');
    assert.equal(idle.activity.state, 'Model: Gemini 4 Neon');
    assert.equal(idle.activity.assets.large_image, 'agy_white_idle');

    // Tail reader sanity
    const parsedTail = readTranscriptTailSignals(transcriptPath);
    assert.equal(parsedTail.model, 'gemini-4-neon-xhigh');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('hook-update.mjs writes state.json atomically and outputs {} fail-open', async () => {
  const tmpData = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-hook-'));
  try {
    const child = spawn(process.execPath, [path.join(PLUGIN_ROOT, 'scripts', 'hook-update.mjs')], {
      env: { ...process.env, DISCORD_RPC_DATA_DIR: tmpData },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const outChunks = [];
    child.stdout.on('data', (c) => outChunks.push(c));
    child.stdin.end(
      JSON.stringify({
        hookEventName: 'PreInvocation',
        conversationId: 'conv-1',
        workspacePaths: ['C:\\work\\alpha'],
        modelName: 'gemini-4-neon-xhigh',
      })
    );
    const code = await new Promise((res) => child.once('exit', res));
    assert.equal(code, 0);
    assert.equal(Buffer.concat(outChunks).toString('utf8').trim(), '{}');

    const saved = JSON.parse(await fs.readFile(path.join(tmpData, 'state.json'), 'utf8'));
    assert.equal(saved.hookEventName, 'PreInvocation');
    assert.deepEqual(saved.workspacePaths, ['C:\\work\\alpha']);
  } finally {
    await fs.rm(tmpData, { recursive: true, force: true });
  }
});

test('daemon.mjs handles zero-tool MCP handshake and exits cleanly on stdin close', async () => {
  const tmpData = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-mcp-'));
  try {
    // Verify plug-and-play default clientId, custom override, and reset-to-default
    const initial = loadConfigSync({ DISCORD_RPC_DATA_DIR: tmpData });
    assert.equal(initial.showWorkspace, true);
    assert.equal(initial.clientId, DEFAULT_CLIENT_ID);
    const updated = await saveConfigPatch(
      { showWorkspace: false, showModel: false, clientId: '999999999999999999' },
      { DISCORD_RPC_DATA_DIR: tmpData }
    );
    assert.equal(updated.showWorkspace, false);
    assert.equal(updated.showModel, false);
    assert.equal(updated.clientId, '999999999999999999');
    const reset = await saveConfigPatch(
      { clientId: '' },
      { DISCORD_RPC_DATA_DIR: tmpData }
    );
    assert.equal(reset.clientId, DEFAULT_CLIENT_ID);

    const child = spawn(process.execPath, [path.join(PLUGIN_ROOT, 'scripts', 'daemon.mjs')], {
      env: { ...process.env, DISCORD_RPC_DATA_DIR: tmpData },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const lines = [];
    let partial = '';
    child.stdout.on('data', (chunk) => {
      partial += chunk.toString('utf8');
      let nl;
      while ((nl = partial.indexOf('\n')) !== -1) {
        const line = partial.slice(0, nl).trim();
        partial = partial.slice(nl + 1);
        if (line) lines.push(JSON.parse(line));
      }
    });

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');

    // Wait for both responses
    const deadline = Date.now() + 3000;
    while (lines.length < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 30));
    }

    assert.equal(lines.length, 2);
    assert.equal(lines[0].result.serverInfo.name, 'discord-rpc');
    assert.deepEqual(lines[1].result.tools, []); // 0 context tokens!

    child.stdin.end();
    const exitCode = await new Promise((res) => child.once('exit', res));
    assert.equal(exitCode, 0);
  } finally {
    await fs.rm(tmpData, { recursive: true, force: true });
  }
});

test('instance-lock prevents multi-instance IPC conflicts and supports seamless takeover', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-lock-'));
  const leasePath = path.join(tmpDir, 'daemon-lease.json');
  const alivePids = new Set([1001, 2002]);
  const isPidAliveFn = (pid) => alivePids.has(pid);

  try {
    const t0 = 1_700_000_000_000;
    const first = tryAcquireOrRenewLease(leasePath, { pid: 1001, nowMs: t0, isPidAliveFn });
    assert.equal(first.isOwner, true);
    assert.equal(first.holderPid, 1001);

    // Second instance yields while primary is alive and fresh
    const second = tryAcquireOrRenewLease(leasePath, { pid: 2002, nowMs: t0 + 3000, isPidAliveFn });
    assert.equal(second.isOwner, false);
    assert.equal(second.holderPid, 1001);

    // Non-owner cannot release primary's lease
    assert.equal(releaseLease(leasePath, 2002), false);

    // Once primary dies, standby seamlessly takes over
    alivePids.delete(1001);
    const takeover = tryAcquireOrRenewLease(leasePath, { pid: 2002, nowMs: t0 + 6000, isPidAliveFn });
    assert.equal(takeover.isOwner, true);
    assert.equal(takeover.holderPid, 2002);

    // Owner releases cleanly
    assert.equal(releaseLease(leasePath, 2002), true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('update-checker parses GitHub slugs, compares semver, caches results, and respects enabled=false', async () => {
  assert.equal(isNewerVersion('1.1.0', '1.0.0'), true);
  assert.equal(isNewerVersion('v1.0.1', '1.0.0'), true);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('0.9.9', '1.0.0'), false);

  assert.equal(parseGitHubRepoSlug('https://github.com/alice/antigravity-discord-rpc.git'), 'alice/antigravity-discord-rpc');
  assert.equal(parseGitHubRepoSlug('https://github.com/<your-username>/<your-repo>'), '');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-upd-'));
  const cachePath = path.join(tmpDir, 'update-cache.json');
  let fetchCalls = 0;
  const mockFetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v1.2.0',
        html_url: 'https://github.com/alice/antigravity-discord-rpc/releases/tag/v1.2.0',
      }),
    };
  };

  try {
    // Disabled -> zero network calls
    const off = await checkForPluginUpdate({
      currentVersion: '1.0.0',
      repoField: 'https://github.com/alice/antigravity-discord-rpc',
      cachePath,
      enabled: false,
      fetchFn: mockFetch,
    });
    assert.equal(off.updateAvailable, false);
    assert.equal(fetchCalls, 0);

    // Enabled -> fetches once and detects newer release
    const t0 = 1_700_000_000_000;
    const hit = await checkForPluginUpdate({
      currentVersion: '1.0.0',
      repoField: 'https://github.com/alice/antigravity-discord-rpc',
      cachePath,
      enabled: true,
      nowMs: t0,
      fetchFn: mockFetch,
    });
    assert.equal(fetchCalls, 1);
    assert.equal(hit.updateAvailable, true);
    assert.equal(hit.latestVersion, '1.2.0');

    // Second check within TTL uses cache without another fetch
    const cached = await checkForPluginUpdate({
      currentVersion: '1.0.0',
      repoField: 'https://github.com/alice/antigravity-discord-rpc',
      cachePath,
      enabled: true,
      nowMs: t0 + 60_000,
      fetchFn: mockFetch,
    });
    assert.equal(fetchCalls, 1);
    assert.equal(cached.updateAvailable, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('privacy controls: timer modes (uptime/session/hidden), idle auto-hide, and workspace blacklist toggles', () => {
  const appStart = 1_700_000_000_000;
  const sessionStart = 1_700_000_600_000; // +10m later
  const now = 1_700_001_800_000; // +30m after appStart

  const editingState = {
    hookEventName: 'PreInvocation',
    workspacePaths: ['C:\\work\\client-secret-api'],
    sessionStartedAtMs: sessionStart,
    updatedAtMs: now - 5_000,
  };
  const editSignals = {
    model: 'gemini-4-neon-xhigh',
    lastToolCall: { name: 'edit_file', args: { Path: '"C:\\\\work\\\\client-secret-api\\\\keys.ts"' } },
    lastToolErrored: false,
    lastEventAtMs: now - 5_000,
  };

  // 1. Timer modes
  const tUptime = resolveActivitySnapshot({
    state: editingState,
    config: { timerMode: 'uptime' },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: editSignals,
  });
  assert.equal(tUptime.activity.timestamps.start, Math.floor(appStart / 1000));

  const tSession = resolveActivitySnapshot({
    state: editingState,
    config: { timerMode: 'session' },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: editSignals,
  });
  assert.equal(tSession.activity.timestamps.start, Math.floor(sessionStart / 1000));

  const tHidden = resolveActivitySnapshot({
    state: editingState,
    config: { timerMode: 'hidden' },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: editSignals,
  });
  assert.equal(tHidden.activity.timestamps, undefined);

  // 2. Workspace blacklist toggle (OFF vs ON with wildcard pattern)
  assert.equal(
    isWorkspaceBlacklisted('client-secret-api', {
      workspaceBlacklistEnabled: false,
      workspaceBlacklist: ['client-*'],
    }),
    false
  );
  assert.equal(
    isWorkspaceBlacklisted('client-secret-api', {
      workspaceBlacklistEnabled: true,
      workspaceBlacklist: ['client-*'],
    }),
    true
  );

  const blOff = resolveActivitySnapshot({
    state: editingState,
    config: {
      showWorkspace: true,
      showFileName: true,
      showModel: true,
      workspaceBlacklistEnabled: false,
      workspaceBlacklist: ['client-*'],
    },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: editSignals,
  });
  assert.equal(blOff.workspaceRedacted, false);
  assert.equal(blOff.activity.details, 'Editing keys.ts');
  assert.equal(blOff.activity.state, 'Workspace: client-secret-api · Gemini 4 Neon');

  const blOn = resolveActivitySnapshot({
    state: editingState,
    config: {
      showWorkspace: true,
      showFileName: true,
      showModel: true,
      workspaceBlacklistEnabled: true,
      workspaceBlacklist: ['client-*'],
    },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: editSignals,
  });
  assert.equal(blOn.workspaceRedacted, true);
  assert.equal(blOn.activity.details, 'Editing code'); // filename redacted too!
  assert.equal(blOn.activity.state, 'Private workspace · Gemini 4 Neon');

  // 3. Auto-hide when idle toggle
  const idleState = {
    hookEventName: 'Stop',
    terminationReason: 'NO_TOOL_CALL',
    fullyIdle: true,
    updatedAtMs: now - 20 * 60_000, // idle 20 minutes
  };
  const idleSignals = { model: 'gemini-4-neon-xhigh', lastToolCall: null, lastToolErrored: false, lastEventAtMs: now - 20 * 60_000 };

  const hideOff = resolveActivitySnapshot({
    state: idleState,
    config: { idleHideEnabled: false, idleHideMinutes: 15 },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: idleSignals,
  });
  assert.equal(hideOff.shouldHidePresence, false);

  const hideOnNotYet = resolveActivitySnapshot({
    state: idleState,
    config: { idleHideEnabled: true, idleHideMinutes: 30 },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: idleSignals,
  });
  assert.equal(hideOnNotYet.shouldHidePresence, false);

  const hideOnTriggered = resolveActivitySnapshot({
    state: idleState,
    config: { idleHideEnabled: true, idleHideMinutes: 15 },
    appStartedAtMs: appStart,
    nowMs: now,
    transcriptSignals: idleSignals,
  });
  assert.equal(hideOnTriggered.shouldHidePresence, true);
});

test('git-info reads branch & origin remote without spawning git, handles worktrees, and strips credentials', async () => {
  // Remote normalization & security checks
  assert.equal(normalizeGitRemoteUrl('git@github.com:alice/my-app.git'), 'https://github.com/alice/my-app');
  assert.equal(normalizeGitRemoteUrl('ssh://git@gitlab.com:22/team/api.git'), 'https://gitlab.com/team/api');
  assert.equal(
    normalizeGitRemoteUrl('https://alice:example_token_123@github.com/alice/my-app.git'),
    'https://github.com/alice/my-app'
  );
  assert.equal(normalizeGitRemoteUrl('http://localhost:3000/org/repo.git'), '');
  assert.equal(normalizeGitRemoteUrl('http://192.168.1.10/org/repo.git'), '');
  assert.equal(sanitizeButtonUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeButtonUrl('https://github.com/alice/'), 'https://github.com/alice');

  assert.equal(parseGitHead('ref: refs/heads/feat/discord-rpc\n'), 'feat/discord-rpc');
  assert.equal(parseGitHead('a1b2c3d4e5f60718293a4b5c6d7e8f9012345678\n'), 'a1b2c3d');

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-git-'));
  try {
    // 1. Standard .git directory
    const repoDir = path.join(tmpRoot, 'main-repo');
    await fs.mkdir(path.join(repoDir, '.git'), { recursive: true });
    await fs.writeFile(path.join(repoDir, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
    await fs.writeFile(
      path.join(repoDir, '.git', 'config'),
      '[core]\n\trepositoryformatversion = 0\n[remote "origin"]\n\turl = git@github.com:alice/main-repo.git\n',
      'utf8'
    );
    const info = readWorkspaceGitInfo(repoDir, { skipCache: true });
    assert.equal(info.branch, 'main');
    assert.equal(info.repoUrl, 'https://github.com/alice/main-repo');

    // 2. Git worktree (.git file pointing to gitdir + commondir)
    const wtDir = path.join(tmpRoot, 'wt-feature');
    const wtGitDir = path.join(repoDir, '.git', 'worktrees', 'wt-feature');
    await fs.mkdir(wtDir, { recursive: true });
    await fs.mkdir(wtGitDir, { recursive: true });
    await fs.writeFile(path.join(wtDir, '.git'), `gitdir: ${wtGitDir}\n`, 'utf8');
    await fs.writeFile(path.join(wtGitDir, 'HEAD'), 'ref: refs/heads/feat/worktree\n', 'utf8');
    await fs.writeFile(path.join(wtGitDir, 'commondir'), '../..\n', 'utf8');

    const wtInfo = readWorkspaceGitInfo(wtDir, { skipCache: true });
    assert.equal(wtInfo.branch, 'feat/worktree');
    assert.equal(wtInfo.repoUrl, 'https://github.com/alice/main-repo');
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Antigravity-native features: chained model cleanup, subagent/swarm detection, git branch, repo button, and session stats', async () => {
  // Always-on chained model cleanup
  assert.equal(formatModelName('gemini-4-hydrogen-tiered-xhigh'), 'Gemini 4 Hydrogen');
  assert.equal(formatModelName('gemini-2.5-pro-preview-06-05'), 'Gemini 2.5 Pro');
  assert.equal(formatModelName('claude-sonnet-4-5-thinking-high'), 'Claude Sonnet 4 5');
  assert.equal(formatContextTokens(68400), '68k');
  assert.equal(formatContextTokens(1_250_000), '1.3M');
  assert.equal(formatSessionStats({ turnCount: 14, contextTokens: 68400 }), 'Turn 14 · 68k ctx');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-native-'));
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  const nowIso = new Date().toISOString();

  try {
    // Write realistic transcript with 2 real USER_INPUT turns, 1 escaped mention inside tool output,
    // swarm spawning 3 workers then killing 1 (2 active), and token usage (68k ctx)
    const lines = [
      JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: nowIso, content: 'hi' }),
      JSON.stringify({
        step_index: 1,
        type: 'GENERIC',
        created_at: nowIso,
        content: 'Escaped mention: {\\"type\\":\\"USER_INPUT\\"} should not count as a turn',
      }),
      JSON.stringify({
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-hydrogen-tiered-xhigh',
        input_tokens: 4000,
        cache_read_tokens: 40000,
        tool_calls: [
          {
            name: 'swarm',
            args: { action: '"add"', name: '"worker"', tasks: '["a","b","c"]' },
          },
        ],
      }),
      JSON.stringify({ step_index: 3, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: nowIso, content: 'next' }),
      JSON.stringify({
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-hydrogen-tiered-xhigh',
        input_tokens: 3400,
        cache_read_tokens: 65000,
        tool_calls: [{ name: 'swarm', args: { action: '"kill"', name: '"worker-3"' } }],
      }),
    ];
    await fs.writeFile(transcriptPath, lines.join('\n') + '\n', 'utf8');

    const signals = readTranscriptTailSignals(transcriptPath);
    assert.equal(signals.turnCount, 2);
    assert.equal(signals.contextTokens, 68400);
    assert.equal(signals.swarmActiveWorkers, 2);

    const baseState = {
      hookEventName: 'PreInvocation',
      workspacePaths: ['C:\\dev\\my-app'],
      transcriptPath,
      updatedAtMs: Date.now(),
    };
    const fakeGit = { branch: 'main', repoUrl: 'https://github.com/alice/my-app' };

    // Default config: showGitBranch=true, showSessionStats=false, showRepoButton=false
    const defaultsSnap = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true, showGitBranch: true, showModel: true, showSessionStats: false, showRepoButton: false },
      gitInfo: fakeGit,
    });
    assert.equal(defaultsSnap.activity.details, 'Swarm · 2 workers active');
    assert.equal(defaultsSnap.activity.state, 'Workspace: my-app (main) · Gemini 4 Hydrogen');
    assert.equal(defaultsSnap.activity.buttons, undefined);

    // Enable showSessionStats & showRepoButton, toggle showGitBranch OFF
    const fullSnap = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true, showGitBranch: false, showModel: true, showSessionStats: true, showRepoButton: true },
      gitInfo: fakeGit,
    });
    assert.equal(fullSnap.activity.state, 'Workspace: my-app · Gemini 4 Hydrogen · Turn 2 · 68k ctx');
    assert.deepEqual(fullSnap.activity.buttons, [{ label: 'View Repo', url: 'https://github.com/alice/my-app' }]);

    // Browser, Research, and Custom Role Subagent + Blacklist redaction
    const browserSnap = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true, showGitBranch: true, showRepoButton: true },
      gitInfo: fakeGit,
      transcriptSignals: {
        ...signals,
        lastToolCall: { name: 'invoke_subagent', args: { TypeName: '"browser"', Role: '"Portal Uploader"' } },
      },
    });
    assert.equal(browserSnap.activity.details, 'Running Browser Agent');

    const customRoleSnap = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true, showGitBranch: true, showRepoButton: true },
      gitInfo: fakeGit,
      transcriptSignals: {
        ...signals,
        lastToolCall: { name: 'invoke_subagent', args: { TypeName: '"self"', Role: '"Database Debugger"' } },
      },
    });
    assert.equal(customRoleSnap.activity.details, 'Subagent · Database Debugger');

    // Blacklisted workspace redacts branch, repo button, AND custom subagent role!
    const privateSnap = resolveActivitySnapshot({
      state: baseState,
      config: {
        showWorkspace: true,
        showGitBranch: true,
        showRepoButton: true,
        workspaceBlacklistEnabled: true,
        workspaceBlacklist: ['my-app'],
      },
      gitInfo: fakeGit,
      transcriptSignals: {
        ...signals,
        lastToolCall: { name: 'invoke_subagent', args: { TypeName: '"self"', Role: '"Secret Client Auditor"' } },
      },
    });
    assert.equal(privateSnap.activity.details, 'Running Subagent');
    assert.equal(privateSnap.activity.state, 'Private workspace · Gemini 4 Hydrogen');
    assert.equal(privateSnap.activity.buttons, undefined);

    // Fallback custom button URL when no git origin exists
    const fallbackBtnSnap = resolveActivitySnapshot({
      state: baseState,
      config: {
        showRepoButton: true,
        customButtonUrl: 'https://github.com/alice',
      },
      gitInfo: { branch: '', repoUrl: '' },
      transcriptSignals: { ...signals, lastToolCall: { name: 'run_workflow', args: {} } },
    });
    assert.equal(fallbackBtnSnap.activity.details, 'Running Agent Workflow');
    assert.deepEqual(fallbackBtnSnap.activity.buttons, [{ label: 'View GitHub', url: 'https://github.com/alice' }]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('language detection fallback, dual Discord buttons with custom label, and resetConfig', async () => {
  assert.equal(detectLanguageFromFileName('App.tsx'), 'TypeScript');
  assert.equal(detectLanguageFromFileName('server.py'), 'Python');
  assert.equal(detectLanguageFromFileName('main.rs'), 'Rust');
  assert.equal(detectLanguageFromFileName('Dockerfile'), 'Docker');
  assert.equal(detectLanguageFromFileName('notes.unknownext'), '');

  const baseState = {
    hookEventName: 'PreInvocation',
    workspacePaths: ['C:\\dev\\open-lib'],
    updatedAtMs: Date.now(),
  };

  // Hidden filename shows language on normal workspace
  const readRust = resolveActivitySnapshot({
    state: baseState,
    config: { showFileName: false },
    transcriptSignals: {
      model: 'gemini-4-neon-xhigh',
      lastToolCall: { name: 'read_file', args: { Path: '"C:\\\\dev\\\\open-lib\\\\src\\\\lib.rs"' } },
      lastToolErrored: false,
      lastEventAtMs: Date.now(),
    },
  });
  assert.equal(readRust.activity.details, 'Reading Rust');

  // Unknown extension falls back to generic label
  const editUnknown = resolveActivitySnapshot({
    state: baseState,
    config: { showFileName: false },
    transcriptSignals: {
      model: 'gemini-4-neon-xhigh',
      lastToolCall: { name: 'edit_file', args: { Path: '"C:\\\\dev\\\\open-lib\\\\data.weird"' } },
      lastToolErrored: false,
      lastEventAtMs: Date.now(),
    },
  });
  assert.equal(editUnknown.activity.details, 'Editing code');

  // Dual Discord buttons: View Repo + 2nd custom button with custom label
  const dualBtns = resolveActivitySnapshot({
    state: baseState,
    config: {
      showRepoButton: true,
      customButtonLabel: 'My Portfolio',
      customButtonUrl: 'https://alice.dev',
    },
    gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/open-lib' },
    transcriptSignals: { model: '', lastToolCall: null, lastToolErrored: false, lastEventAtMs: Date.now() },
  });
  assert.deepEqual(dualBtns.activity.buttons, [
    { label: 'View Repo', url: 'https://github.com/alice/open-lib' },
    { label: 'My Portfolio', url: 'https://alice.dev' },
  ]);

  // Deduplicates when custom URL matches git origin (keeps custom label)
  const dedupBtns = resolveActivitySnapshot({
    state: baseState,
    config: {
      showRepoButton: true,
      customButtonLabel: 'Star on GitHub',
      customButtonUrl: 'https://github.com/alice/open-lib',
    },
    gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/open-lib' },
    transcriptSignals: { model: '', lastToolCall: null, lastToolErrored: false, lastEventAtMs: Date.now() },
  });
  assert.deepEqual(dedupBtns.activity.buttons, [
    { label: 'Star on GitHub', url: 'https://github.com/alice/open-lib' },
  ]);

  // resetConfig restores DEFAULT_CONFIG cleanly
  const tmpData = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-reset-'));
  try {
    await saveConfigPatch(
      { showWorkspace: false, showSessionStats: true, customButtonLabel: 'X', timerMode: 'hidden' },
      { DISCORD_RPC_DATA_DIR: tmpData }
    );
    const restored = await resetConfig({ DISCORD_RPC_DATA_DIR: tmpData });
    assert.equal(restored.showWorkspace, DEFAULT_CONFIG.showWorkspace);
    assert.equal(restored.showSessionStats, DEFAULT_CONFIG.showSessionStats);
    assert.equal(restored.customButtonLabel, '');
    assert.equal(restored.timerMode, DEFAULT_CONFIG.timerMode);
  } finally {
    await fs.rm(tmpData, { recursive: true, force: true });
  }
});

test('stack-detector identifies common frameworks/runtimes without spawning subprocesses', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-stack-'));
  try {
    const nextDir = path.join(tmpRoot, 'web-next');
    await fs.mkdir(nextDir, { recursive: true });
    await fs.writeFile(path.join(nextDir, 'package.json'), JSON.stringify({ dependencies: { next: '15.0.0', react: '19.0.0' } }));
    assert.equal(detectWorkspaceTechStack(nextDir, { skipCache: true }), 'Next.js');

    const rustDir = path.join(tmpRoot, 'cli-rust');
    await fs.mkdir(rustDir, { recursive: true });
    await fs.writeFile(path.join(rustDir, 'Cargo.toml'), '[package]\nname = "demo"\n');
    assert.equal(detectWorkspaceTechStack(rustDir, { skipCache: true }), 'Rust');

    const pyDir = path.join(tmpRoot, 'api-py');
    await fs.mkdir(pyDir, { recursive: true });
    await fs.writeFile(path.join(pyDir, 'pyproject.toml'), '[project]\ndependencies = ["fastapi"]\n');
    assert.equal(detectWorkspaceTechStack(pyDir, { skipCache: true }), 'FastAPI');

    const flutterDir = path.join(tmpRoot, 'mobile-app');
    await fs.mkdir(flutterDir, { recursive: true });
    await fs.writeFile(path.join(flutterDir, 'pubspec.yaml'), 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n');
    assert.equal(detectWorkspaceTechStack(flutterDir, { skipCache: true }), 'Flutter');

    const pluginDir = path.join(tmpRoot, 'agy-plugin');
    await fs.mkdir(pluginDir, { recursive: true });
    await fs.writeFile(path.join(pluginDir, 'plugin.json'), '{"name":"demo"}');
    assert.equal(detectWorkspaceTechStack(pluginDir, { skipCache: true }), 'Antigravity Plugin');
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Discord RPC enhancements: party.size progress, agent focus, rich tooltips, activity type, templates, allowlist, and quiet hours', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-enh-'));
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  const nowIso = new Date().toISOString();

  try {
    const lines = [
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-neon-xhigh',
        input_tokens: 5000,
        cache_read_tokens: 63000,
        tool_calls: [
          { name: 'update_focus', args: { focus: '"Verifying build & unit tests"' } },
          {
            name: 'update_steps',
            args: {
              steps: JSON.stringify([
                { title: 'Build backend', status: 'done' },
                { title: 'Update sidebar', status: 'in_progress' },
                { title: 'Run tests', status: 'pending' },
                { title: 'Sync plugin', status: 'pending' },
              ]),
            },
          },
          { name: 'run_command', args: { CommandLine: '"npm test"' } },
        ],
      }),
    ];
    await fs.writeFile(transcriptPath, lines.join('\n') + '\n', 'utf8');

    const signals = readTranscriptTailSignals(transcriptPath);
    assert.equal(signals.agentFocus, 'Verifying build & unit tests');
    assert.deepEqual(signals.stepProgress, {
      current: 2,
      total: 4,
      done: 1,
      inProgress: 1,
      activeTitle: 'Update sidebar',
    });

    const state = {
      conversationId: 'conv-abc',
      hookEventName: 'PreInvocation',
      workspacePaths: ['C:\\dev\\my-next-app'],
      transcriptPath,
      updatedAtMs: Date.now(),
    };

    // 1. Party progress, agent focus, tech stack, rich hover tooltip, Watching activity type
    const snap = resolveActivitySnapshot({
      state,
      config: {
        activityType: 3, // Watching
        showWorkspace: true,
        showGitBranch: true,
        showTechStack: true,
        showModel: true,
        showAgentFocus: true,
        showStepProgress: true,
        iconMode: 'split',
      },
      gitInfo: { branch: 'main', repoUrl: '' },
      techStack: 'Next.js',
    });
    assert.equal(snap.activity.type, 3);
    assert.equal(snap.activity.details, 'Verifying build & unit tests');
    assert.equal(snap.activity.state, 'Workspace: my-next-app (main) · Next.js · Gemini 4 Neon');
    assert.deepEqual(snap.activity.party.size, [2, 4]);
    assert.equal(snap.activity.assets.large_text, 'Google Antigravity · Working · Next.js · main · Gemini 4 Neon');
    assert.equal(snap.activity.assets.small_text, 'Working · Verifying build & unit tests');

    // 2. Custom Idle Text & Custom Format Templates
    assert.equal(renderStatusTemplate('{workspace} ({branch}) · {stack}', { workspace: 'demo', branch: '', stack: 'Rust' }), 'demo · Rust');
    const customIdle = resolveActivitySnapshot({
      state: { ...state, hookEventName: 'Stop', fullyIdle: true },
      config: {
        customIdleText: 'Coffee break',
        customStateTemplate: 'Building {workspace} with {stack} ({model})',
        showWorkspace: true,
        showTechStack: true,
        showModel: true,
      },
      gitInfo: { branch: 'main', repoUrl: '' },
      techStack: 'Next.js',
    });
    assert.equal(customIdle.activity.details, 'Coffee break');
    assert.equal(customIdle.activity.state, 'Building my-next-app with Next.js (Gemini 4 Neon)');

    // 3. Allowlist mode: hides unlisted folders by default, allows listed public repo
    assert.equal(
      isWorkspaceBlacklisted('secret-corp', {
        workspaceBlacklistEnabled: true,
        workspaceFilterMode: 'allowlist',
        workspaceBlacklist: ['my-next-app'],
      }),
      true
    );
    assert.equal(
      isWorkspaceBlacklisted('my-next-app', {
        workspaceBlacklistEnabled: true,
        workspaceFilterMode: 'allowlist',
        workspaceBlacklist: ['my-next-app'],
      }),
      false
    );

    // 4. Quiet hours: daytime (09:00-17:00) and overnight (23:00-07:00)
    const noon = new Date(2026, 5, 1, 12, 30, 0).getTime();
    const evening = new Date(2026, 5, 1, 20, 0, 0).getTime();
    const lateNight = new Date(2026, 5, 1, 1, 30, 0).getTime();
    assert.equal(
      isWithinQuietHours({ quietHoursEnabled: true, quietHoursStart: '09:00', quietHoursEnd: '17:00' }, noon),
      true
    );
    assert.equal(
      isWithinQuietHours({ quietHoursEnabled: true, quietHoursStart: '09:00', quietHoursEnd: '17:00' }, evening),
      false
    );
    assert.equal(
      isWithinQuietHours({ quietHoursEnabled: true, quietHoursStart: '23:00', quietHoursEnd: '07:00' }, lateNight),
      true
    );

    const quietSnap = resolveActivitySnapshot({
      state,
      config: { quietHoursEnabled: true, quietHoursStart: '09:00', quietHoursEnd: '17:00' },
      nowMs: noon,
      gitInfo: { branch: 'main', repoUrl: '' },
      techStack: 'Next.js',
    });
    assert.equal(quietSnap.shouldHidePresence, true);
    assert.equal(quietSnap.hideReason, 'quiet_hours');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('advanced Discord RPC: status_display_type, clickable URLs, custom large image, aliases, git merge/rebase, MCP detection, 2-stage away, pipe slots, and importConfig', async () => {
  // 1. Pipe slot targeting
  assert.deepEqual(getDefaultIpcPipePaths('win32', {}, 2), ['\\\\?\\pipe\\discord-ipc-2']);
  assert.equal(getDefaultIpcPipePaths('win32', {}, 'auto').length, 10);

  // 2. Git merge/rebase detection + repo file URL builder
  const tmpGit = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-gitop-'));
  try {
    await fs.mkdir(path.join(tmpGit, '.git', 'rebase-merge'), { recursive: true });
    await fs.writeFile(path.join(tmpGit, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
    await fs.writeFile(
      path.join(tmpGit, '.git', 'config'),
      '[remote "origin"]\n\turl = https://github.com/alice/demo.git\n',
      'utf8'
    );
    const rebasing = readWorkspaceGitInfo(tmpGit, { skipCache: true });
    assert.equal(rebasing.operation, 'rebasing');

    const fileUrl = buildRepoFileUrl(
      'https://github.com/alice/demo',
      'main',
      tmpGit,
      path.join(tmpGit, 'src', 'App.tsx')
    );
    assert.equal(fileUrl, 'https://github.com/alice/demo/blob/main/src/App.tsx');
  } finally {
    await fs.rm(tmpGit, { recursive: true, force: true });
  }

  // 3. Workspace alias resolution (exact & wildcard)
  assert.equal(
    resolveWorkspaceAlias('client-bank-api', { workspaceAliases: { 'client-*': 'Freelance Backend' } }),
    'Freelance Backend'
  );

  // 4. status_display_type, clickable URLs, custom external large_image, git operation, workspace alias
  const now = 1_700_001_000_000;
  const editState = {
    hookEventName: 'PreInvocation',
    workspacePaths: ['C:\\dev\\client-bank-api'],
    updatedAtMs: now - 3000,
  };
  const editSignals = {
    model: 'gemini-4-neon-xhigh',
    lastToolCall: { name: 'edit_file', args: { Path: '"C:\\\\dev\\\\client-bank-api\\\\src\\\\index.ts"' } },
    lastToolErrored: false,
    lastEventAtMs: now - 3000,
  };
  const richSnap = resolveActivitySnapshot({
    state: editState,
    config: {
      statusDisplayType: 2, // Details in member list
      clickableLinks: true,
      customLargeImageUrl: 'https://cdn.example.com/custom-logo.png',
      showWorkspace: true,
      showGitBranch: true,
      showFileName: true,
      showModel: true,
      workspaceAliases: { 'client-*': 'Freelance Backend' },
    },
    nowMs: now,
    transcriptSignals: editSignals,
    gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/demo', operation: 'merging' },
    techStack: 'Node.js',
  });
  assert.equal(richSnap.activity.status_display_type, 2);
  assert.equal(richSnap.activity.state, 'Workspace: Freelance Backend (main · merging) · Node.js · Gemini 4 Neon');
  assert.equal(richSnap.activity.state_url, 'https://github.com/alice/demo');
  assert.equal(richSnap.activity.details_url, 'https://github.com/alice/demo/blob/main/src/index.ts');
  assert.equal(richSnap.activity.assets.large_image, 'https://cdn.example.com/custom-logo.png');
  assert.equal(richSnap.activity.assets.large_url, 'https://github.com/alice/demo');
  assert.equal(richSnap.activity.assets.small_image, 'badge_working');

  // 5. Smart MCP tool detection + private workspace redaction
  const mcpSnap = resolveActivitySnapshot({
    state: editState,
    config: { showWorkspace: true },
    nowMs: now,
    transcriptSignals: {
      ...editSignals,
      lastToolCall: { name: 'call_mcp_tool', args: { ServerName: '"datagrip"', ToolName: '"execute_sql_query"' } },
    },
    gitInfo: { branch: '', repoUrl: '', operation: '' },
    techStack: '',
  });
  assert.equal(mcpSnap.activity.details, 'Querying Database (DataGrip)');

  const mcpRedacted = resolveActivitySnapshot({
    state: editState,
    config: { workspaceBlacklistEnabled: true, workspaceBlacklist: ['client-*'] },
    nowMs: now,
    transcriptSignals: {
      ...editSignals,
      lastToolCall: { name: 'call_mcp_tool', args: { ServerName: '"internal-secret-mcp"' } },
    },
    gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/demo', operation: '' },
    techStack: 'Node.js',
  });
  assert.equal(mcpRedacted.activity.details, 'Using MCP tool');
  assert.equal(mcpRedacted.activity.state_url, undefined);

  // 6. 2-Stage Idle -> Away -> Auto-Hide
  const idle8m = {
    hookEventName: 'Stop',
    fullyIdle: true,
    updatedAtMs: now - 8 * 60_000,
  };
  const awaySnap = resolveActivitySnapshot({
    state: idle8m,
    config: { awayEnabled: true, awayMinutes: 5, customAwayText: 'Getting coffee', idleHideEnabled: true, idleHideMinutes: 15 },
    nowMs: now,
    transcriptSignals: { model: '', lastToolCall: null, lastToolErrored: false, lastEventAtMs: now - 8 * 60_000 },
  });
  assert.equal(awaySnap.isAway, true);
  assert.equal(awaySnap.badgeLabel, 'Away');
  assert.equal(awaySnap.activity.details, 'Getting coffee');
  assert.equal(awaySnap.shouldHidePresence, false);

  // 7. importConfig normalizes safely
  const tmpData = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-imp-'));
  try {
    const imported = await importConfig(
      {
        statusDisplayType: 1,
        discordPipeSlot: 2,
        clickableLinks: true,
        workspaceAliases: { 'my-secret': 'Open API' },
        invalidFieldIgnored: 999,
      },
      { DISCORD_RPC_DATA_DIR: tmpData }
    );
    assert.equal(imported.statusDisplayType, 1);
    assert.equal(imported.discordPipeSlot, 2);
    assert.equal(imported.clickableLinks, true);
    assert.deepEqual(imported.workspaceAliases, { 'my-secret': 'Open API' });
    assert.equal(imported.clientId, DEFAULT_CLIENT_ID);
  } finally {
    await fs.rm(tmpData, { recursive: true, force: true });
  }
});

test('Antigravity-exclusive signals: skills, artifacts, slash modes, effort tier, cache %, and auto-preset by workspace', async () => {
  // 1. Effort extraction & slash command mode parsing
  assert.equal(extractModelEffort('gemini-4-neon-xhigh'), 'XHigh');
  assert.equal(extractModelEffort('claude-sonnet-4-5-thinking'), 'Thinking');
  assert.equal(extractModelEffort('gemini-4-hydrogen-tiered-high'), 'High');
  assert.equal(extractModelEffort('auto'), '');
  assert.equal(formatCachePercent(98), '98% cache');
  assert.equal(detectSlashCommandMode('<USER_REQUEST>\n/boost refactor auth\n</USER_REQUEST>'), 'Boost Mode');
  assert.equal(detectSlashCommandMode('<USER_REQUEST>\n/grill-me design API\n</USER_REQUEST>'), 'Design Interview');
  assert.equal(resolveWorkspacePreset('work-payroll', { workspacePresets: { 'work-*': 'stealth' } }), 'stealth');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-excl-'));
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  const nowIso = new Date().toISOString();

  try {
    const lines = [
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: nowIso,
        content: '<USER_REQUEST>\n/boost build network lab\n</USER_REQUEST>',
      }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: nowIso,
        model: 'gemini-4-neon-xhigh',
        input_tokens: 2000,
        cache_read_tokens: 98000,
        tool_calls: [
          {
            name: 'read_file',
            args: { Path: '"C:\\\\Users\\\\dev\\\\.agents\\\\skills\\\\packet-tracer\\\\SKILL.md"' },
          },
        ],
      }),
    ];
    await fs.writeFile(transcriptPath, lines.join('\n') + '\n', 'utf8');

    const signals = readTranscriptTailSignals(transcriptPath);
    assert.equal(signals.activeSkill, 'packet-tracer');
    assert.equal(signals.activeMode, 'Boost Mode');
    assert.equal(signals.cacheHitPercent, 98);

    const baseState = {
      hookEventName: 'PreInvocation',
      workspacePaths: ['C:\\dev\\oss-netlab'],
      transcriptPath,
      updatedAtMs: Date.now(),
    };

    // Skill detection + Effort Tier + Cache Hit % + Hover tooltip mode/skill
    const skillSnap = resolveActivitySnapshot({
      state: baseState,
      config: {
        showWorkspace: true,
        showModel: true,
        showEffortTier: true,
        showSessionStats: true,
        showCacheStats: true,
      },
      gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/oss-netlab', operation: '' },
      techStack: 'Node.js',
    });
    assert.equal(skillSnap.activity.details, 'Using Skill · packet-tracer');
    assert.equal(
      skillSnap.activity.state,
      'Workspace: oss-netlab (main) · Node.js · Gemini 4 Neon (XHigh) · Turn 1 · 100k ctx · 98% cache'
    );
    assert.ok(skillSnap.activity.assets.large_text.includes('Boost Mode'));
    assert.ok(skillSnap.activity.assets.large_text.includes('Skill: packet-tracer'));

    // Artifact drafting detection (implementation_plan.md & walkthrough.md)
    const planSnap = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true },
      transcriptSignals: {
        ...signals,
        lastToolCall: {
          name: 'write_file',
          args: {
            Path: '"C:\\\\Users\\\\dev\\\\.gemini\\\\antigravity\\\\brain\\\\abc\\\\implementation_plan.md"',
            ArtifactMetadata: '{"UserFacing":true,"RequestFeedback":false}',
          },
        },
      },
      gitInfo: { branch: '', repoUrl: '', operation: '' },
      techStack: '',
    });
    assert.equal(planSnap.activity.details, 'Drafting Implementation Plan');

    const walkSnap = resolveActivitySnapshot({
      state: baseState,
      config: { showWorkspace: true },
      transcriptSignals: {
        ...signals,
        lastToolCall: {
          name: 'edit_file',
          args: {
            Path: '"C:\\\\Users\\\\dev\\\\.gemini\\\\antigravity\\\\brain\\\\abc\\\\walkthrough.md"',
          },
        },
      },
      gitInfo: { branch: '', repoUrl: '', operation: '' },
      techStack: '',
    });
    assert.equal(walkSnap.activity.details, 'Writing Walkthrough');

    // Auto-Preset by Workspace: work-* -> Stealth, oss-* -> Full
    const stealthAuto = resolveActivitySnapshot({
      state: { ...baseState, workspacePaths: ['C:\\dev\\work-payroll'] },
      config: {
        showWorkspace: true,
        showFileName: true,
        showRepoButton: true,
        timerMode: 'uptime',
        workspacePresets: { 'work-*': 'stealth', 'oss-*': 'full' },
      },
      gitInfo: { branch: 'main', repoUrl: 'https://github.com/corp/payroll', operation: '' },
      techStack: 'Next.js',
    });
    assert.equal(stealthAuto.appliedWorkspacePreset, 'stealth');
    assert.equal(stealthAuto.activity.state, 'Model: Gemini 4 Neon');
    assert.equal(stealthAuto.activity.timestamps, undefined);
    assert.equal(stealthAuto.activity.buttons, undefined);

    const fullAuto = resolveActivitySnapshot({
      state: baseState,
      config: {
        showWorkspace: false,
        showRepoButton: false,
        clickableLinks: false,
        workspacePresets: { 'work-*': 'stealth', 'oss-*': 'full' },
      },
      gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/oss-netlab', operation: '' },
      techStack: 'Node.js',
    });
    assert.equal(fullAuto.appliedWorkspacePreset, 'full');
    assert.equal(fullAuto.activity.state_url, 'https://github.com/alice/oss-netlab');
    assert.deepEqual(fullAuto.activity.buttons, [{ label: 'View Repo', url: 'https://github.com/alice/oss-netlab' }]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('final RPC polish: terminal intent, parallel subagents, multi-root, branch shortening, compaction, snooze, auto logo, plain idle, and custom tooltip', async () => {
  // 1. Terminal intent classifier (zero arg/secret leakage)
  assert.equal(classifyTerminalIntent({ args: { CommandLine: '"npm test -- --secret=xyz"' } }), 'Running Tests');
  assert.equal(classifyTerminalIntent({ args: { CommandLine: '"vite build"' } }), 'Building Project');
  assert.equal(classifyTerminalIntent({ args: { CommandLine: '"git push origin main"' } }), 'Syncing with Git');
  assert.equal(classifyTerminalIntent({ args: { CommandLine: '"docker compose up -d"' } }), 'Managing Containers');
  assert.equal(classifyTerminalIntent({ args: { CommandLine: '"agy plugin validate --strict ."' } }), 'Managing Antigravity Plugins');

  // 2. Versioned Antigravity plugin detection
  const tmpPlugin = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-plugver-'));
  try {
    await fs.writeFile(path.join(tmpPlugin, 'plugin.json'), '{"name":"demo","version":"1.2.3"}');
    assert.equal(detectWorkspaceTechStack(tmpPlugin, { skipCache: true }), 'Antigravity Plugin v1.2.3');
  } finally {
    await fs.rm(tmpPlugin, { recursive: true, force: true });
  }

  // 3. Multi-root workspace, long branch truncation, swarm party.size, custom tooltip, parallel subagents
  const now = 1_700_005_000_000;
  const multiSnap = resolveActivitySnapshot({
    state: {
      conversationId: 'conv-multi',
      hookEventName: 'PreInvocation',
      workspacePaths: ['C:\\dev\\frontend', 'C:\\dev\\backend'],
      updatedAtMs: now - 2000,
    },
    config: {
      showWorkspace: true,
      showGitBranch: true,
      showStepProgress: true,
      logoVariant: 'auto',
      hostTheme: 'light',
      customLargeTextTemplate: 'Agy · {progress} · {step}',
    },
    nowMs: now,
    gitInfo: { branch: 'feat/jira-9999-very-long-authentication-branch-name', repoUrl: '', operation: '' },
    techStack: 'React',
    transcriptSignals: {
      model: 'gemini-4-neon-xhigh',
      lastToolCall: { name: 'invoke_subagent', args: { TypeName: '"browser"' } },
      parallelSubagents: [
        { typeName: 'browser', roleName: 'UI Checker' },
        { typeName: 'research', roleName: 'Docs Finder' },
      ],
      swarmActiveWorkers: 2,
      swarmSpawnedTotal: 3,
      stepProgress: { current: 2, total: 5, done: 1, inProgress: 1, activeTitle: 'Wire auth API' },
      lastToolErrored: false,
      lastEventAtMs: now - 2000,
    },
  });
  assert.equal(multiSnap.activity.details, 'Browser + Research Agents');
  assert.ok(multiSnap.activity.state.includes('Workspace: frontend (+1 more) (feat/jira-9999-very-lon…)'));
  assert.equal(multiSnap.logoVariant, 'dark'); // auto + light host theme -> light squircle ('dark' glyph)
  assert.equal(multiSnap.activity.assets.large_text, 'Agy · Step 2/5 · Wire auth API');
  assert.deepEqual(multiSnap.activity.party.size, [2, 5]);

  // 4. Swarm party.size when no checklist active
  const swarmPartySnap = resolveActivitySnapshot({
    state: { conversationId: 'conv-swarm', hookEventName: 'PreInvocation', workspacePaths: ['C:\\dev\\app'], updatedAtMs: now - 1000 },
    config: { showStepProgress: true },
    nowMs: now,
    gitInfo: { branch: '', repoUrl: '', operation: '' },
    techStack: '',
    transcriptSignals: {
      model: '',
      lastToolCall: { name: 'swarm', args: { action: '"status"' } },
      swarmActiveWorkers: 2,
      swarmSpawnedTotal: 3,
      lastToolErrored: false,
      lastEventAtMs: now - 1000,
    },
  });
  assert.equal(swarmPartySnap.activity.details, 'Swarm · 2 workers active');
  assert.deepEqual(swarmPartySnap.activity.party.size, [2, 3]);

  // 5. Compaction awareness, Custom Blocked/Waiting text, Plain Logo When Idle, Temporary Snooze
  const compactSnap = resolveActivitySnapshot({
    state: { hookEventName: 'Stop', fullyIdle: true, updatedAtMs: now - 5000 },
    config: {},
    nowMs: now,
    transcriptSignals: {
      model: '',
      lastToolCall: null,
      activeMode: 'Compacting Context',
      lastUserInputAtMs: now - 5000,
      lastToolErrored: false,
      lastEventAtMs: now - 5000,
    },
  });
  assert.equal(compactSnap.badgeState, 'working');
  assert.equal(compactSnap.activity.details, 'Compacting Context');

  const plainIdleSnap = resolveActivitySnapshot({
    state: { hookEventName: 'Stop', fullyIdle: true, updatedAtMs: now - 60_000 },
    config: { plainLogoWhenIdle: true, logoVariant: 'color', snoozeUntilMs: now + 600_000 },
    nowMs: now,
    transcriptSignals: { model: '', lastToolCall: null, lastToolErrored: false, lastEventAtMs: now - 60_000 },
  });
  assert.equal(plainIdleSnap.activity.assets.large_image, 'agy_color_original');
  assert.equal(plainIdleSnap.shouldHidePresence, true);
  assert.equal(plainIdleSnap.hideReason, 'snoozed');

  const customBlockedSnap = resolveActivitySnapshot({
    state: { hookEventName: 'Stop', terminationReason: 'ERROR', error: 'Boom', fullyIdle: true, updatedAtMs: now - 1000 },
    config: { customBlockedText: 'Debugging a tricky bug' },
    nowMs: now,
    transcriptSignals: { model: '', lastToolCall: null, lastToolErrored: true, lastEventAtMs: now - 1000 },
  });
  assert.equal(customBlockedSnap.activity.details, 'Debugging a tricky bug');
});

test('final completeness wave: secret auto-redaction, smart disambiguation, file roles, git worktree/unpushed, Listening type, small_url, task timer, and surface/out vars', async () => {
  // 1. Sensitive file guard
  assert.equal(isSensitiveFileName('.env.production'), true);
  assert.equal(isSensitiveFileName('aws-credentials.json'), true);
  assert.equal(isSensitiveFileName('private.pem'), true);
  assert.equal(isSensitiveFileName('App.tsx'), false);

  // 2. Smart generic filename disambiguation
  assert.equal(formatDisplayFileName('index.ts', 'C:\\dev\\app\\src\\api\\index.ts', 'C:\\dev\\app'), 'api/index.ts');
  assert.equal(formatDisplayFileName('page.tsx', 'C:\\dev\\app\\app\\dashboard\\page.tsx', 'C:\\dev\\app'), 'dashboard/page.tsx');
  assert.equal(formatDisplayFileName('App.tsx', 'C:\\dev\\app\\src\\App.tsx', 'C:\\dev\\app'), 'App.tsx');

  // 3. File role nuance when filename is hidden
  assert.equal(classifyFileRole('rpc.test.mjs')?.edit, 'Writing Tests');
  assert.equal(classifyFileRole('README.md')?.edit, 'Writing Docs');
  assert.equal(classifyFileRole('ci.yml', 'C:\\dev\\app\\.github\\workflows\\ci.yml')?.edit, 'Editing CI/CD');
  assert.equal(classifyFileRole('package.json')?.edit, 'Editing Dependencies');
  assert.equal(classifyFileRole('001_init.sql')?.edit, 'Editing Database Schema');

  // 4. Git worktree + unpushed commit SHA comparison
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rpc-wt-sync-'));
  try {
    const mainRepo = path.join(tmpRoot, 'main-repo');
    const wtRepo = path.join(tmpRoot, 'wt-branch');
    const wtGitDir = path.join(mainRepo, '.git', 'worktrees', 'wt-branch');
    await fs.mkdir(path.join(mainRepo, '.git', 'refs', 'heads'), { recursive: true });
    await fs.mkdir(path.join(mainRepo, '.git', 'refs', 'remotes', 'origin'), { recursive: true });
    await fs.mkdir(wtGitDir, { recursive: true });
    await fs.mkdir(wtRepo, { recursive: true });

    await fs.writeFile(path.join(wtRepo, '.git'), `gitdir: ${wtGitDir}\n`);
    await fs.writeFile(path.join(wtGitDir, 'commondir'), '../..\n');
    await fs.writeFile(path.join(wtGitDir, 'HEAD'), 'ref: refs/heads/feat\n');
    await fs.writeFile(path.join(mainRepo, '.git', 'refs', 'heads', 'feat'), '1'.repeat(40) + '\n');
    await fs.writeFile(path.join(mainRepo, '.git', 'refs', 'remotes', 'origin', 'feat'), '2'.repeat(40) + '\n');

    const wtInfo = readWorkspaceGitInfo(wtRepo, { skipCache: true });
    assert.equal(wtInfo.isWorktree, true);
    assert.equal(wtInfo.hasUnpushed, true);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }

  // 5. Secret file redaction even when showFileName=true & clickableLinks=true
  const now = 1_700_009_000_000;
  const secretSnap = resolveActivitySnapshot({
    state: {
      hookEventName: 'PreInvocation',
      workspacePaths: ['C:\\dev\\my-app'],
      updatedAtMs: now - 1000,
    },
    config: { showFileName: true, clickableLinks: true },
    nowMs: now,
    gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/my-app', operation: '', isWorktree: false, hasUnpushed: false },
    techStack: 'Node.js',
    transcriptSignals: {
      model: 'gemini-4-neon-xhigh',
      lastToolCall: { name: 'edit_file', args: { Path: '"C:\\\\dev\\\\my-app\\\\.env.local"' } },
      lastToolErrored: false,
      lastEventAtMs: now - 1000,
    },
  });
  assert.equal(secretSnap.sensitiveFile, true);
  assert.equal(secretSnap.activity.details, 'Editing config');
  assert.equal(secretSnap.activity.details_url, 'https://github.com/alice/my-app'); // never exposes .env.local path!

  // 6. Listening type, small_url, custom small_text, customRepoButtonLabel, Task timer, worktree + unpushed *, {surface}/{out}/{folder}
  const taskStart = now - 90_000;
  const fullSnap = resolveActivitySnapshot({
    state: {
      hookEventName: 'PreInvocation',
      surface: 'CLI',
      workspacePaths: ['C:\\dev\\my-app'],
      sessionStartedAtMs: now - 600_000,
      taskStartedAtMs: taskStart,
      updatedAtMs: now - 1000,
    },
    config: {
      activityType: 2, // Listening
      timerMode: 'task',
      iconMode: 'split',
      clickableLinks: true,
      showRepoButton: true,
      customRepoButtonLabel: 'Source Code',
      customSmallTextTemplate: '{surface} · {folder} · {out}',
      showWorkspace: true,
      showGitBranch: true,
    },
    nowMs: now,
    gitInfo: { branch: 'main', repoUrl: 'https://github.com/alice/my-app', operation: '', isWorktree: true, hasUnpushed: true },
    techStack: 'Next.js',
    transcriptSignals: {
      model: 'gemini-4-neon-xhigh',
      outputTokens: 2400,
      lastToolCall: { name: 'edit_file', args: { Path: '"C:\\\\dev\\\\my-app\\\\app\\\\dashboard\\\\page.tsx"' } },
      lastToolErrored: false,
      lastEventAtMs: now - 1000,
    },
  });
  assert.equal(fullSnap.activity.type, 2);
  assert.equal(fullSnap.activity.details, 'Editing dashboard/page.tsx');
  assert.ok(fullSnap.activity.state.includes('(main*)'));
  assert.equal(fullSnap.activity.timestamps.start, Math.floor(taskStart / 1000));
  assert.equal(fullSnap.activity.assets.small_url, 'https://github.com/alice/my-app');
  assert.equal(fullSnap.activity.assets.small_text, 'CLI · dashboard · 2k out');
  assert.ok(fullSnap.activity.assets.large_text.includes('worktree'));
  assert.deepEqual(fullSnap.activity.buttons, [{ label: 'Source Code', url: 'https://github.com/alice/my-app' }]);

  // 7. Custom thinking fallback text & hidden filename role nuance
  const thinkSnap = resolveActivitySnapshot({
    state: { hookEventName: 'PreInvocation', workspacePaths: ['C:\\dev\\my-app'], updatedAtMs: now - 1000 },
    config: { customWorkingText: 'Cooking with AI' },
    nowMs: now,
    gitInfo: { branch: '', repoUrl: '', operation: '' },
    techStack: '',
    transcriptSignals: { model: '', lastToolCall: null, lastToolErrored: false, lastEventAtMs: now - 1000 },
  });
  assert.equal(thinkSnap.activity.details, 'Cooking with AI');

  const testRoleSnap = resolveActivitySnapshot({
    state: { hookEventName: 'PreInvocation', workspacePaths: ['C:\\dev\\my-app'], updatedAtMs: now - 1000 },
    config: { showFileName: false },
    nowMs: now,
    gitInfo: { branch: '', repoUrl: '', operation: '' },
    techStack: '',
    transcriptSignals: {
      model: '',
      lastToolCall: { name: 'edit_file', args: { Path: '"C:\\\\dev\\\\my-app\\\\test\\\\auth.spec.ts"' } },
      lastToolErrored: false,
      lastEventAtMs: now - 1000,
    },
  });
  assert.equal(testRoleSnap.activity.details, 'Writing Tests');
});
