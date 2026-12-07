import { getDataPaths, readJsonSyncSafe, writeJsonAtomicSync } from '../shared/store.mjs';

const MAX_STDIN_BYTES = 128 * 1024;

function readStdin(timeoutMs = 1000) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.off('data', onData);
      process.stdin.off('end', finish);
      process.stdin.off('close', finish);
      process.stdin.off('error', finish);
      process.stdin.pause();
      process.stdin.unref?.();
      resolve(Buffer.concat(chunks).toString('utf8'));
    };

    const onData = (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      const rem = MAX_STDIN_BYTES - total;
      if (rem <= 0) {
        finish();
        return;
      }
      const slice = buf.length > rem ? buf.subarray(0, rem) : buf;
      chunks.push(slice);
      total += slice.length;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text.startsWith('{') && text.endsWith('}')) {
        try {
          JSON.parse(text);
          finish();
        } catch {
          // Wait for remaining chunks
        }
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    timer.unref?.();

    process.stdin.on('data', onData);
    process.stdin.once('end', finish);
    process.stdin.once('close', finish);
    process.stdin.once('error', finish);
  });
}

function exitFailOpen() {
  let done = false;
  const quit = () => {
    if (done) return;
    done = true;
    process.exit(0);
  };
  const guard = setTimeout(quit, 120);
  guard.unref?.();
  try {
    process.stdout.write('{}\n', quit);
  } catch {
    quit();
  }
}

async function main() {
  try {
    const raw = (await readStdin()).trim();
    if (!raw) {
      exitFailOpen();
      return;
    }
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== 'object') {
      exitFailOpen();
      return;
    }

    const { statePath } = getDataPaths();
    const prev = readJsonSyncSafe(statePath, {}) || {};

    const workspacePaths = Array.isArray(payload.workspacePaths)
      ? payload.workspacePaths
      : Array.isArray(payload.workspace_paths)
        ? payload.workspace_paths
        : prev.workspacePaths || [];

    const nowMs = Date.now();
    const nextConversationId =
      payload.conversationId || payload.conversation_id || prev.conversationId || '';
    const nextWorkspaceKey = JSON.stringify(workspacePaths || []);
    const prevWorkspaceKey = JSON.stringify(prev.workspacePaths || []);
    const sessionChanged =
      payload.hookEventName === 'SessionStart' ||
      (nextConversationId && nextConversationId !== (prev.conversationId || '')) ||
      (nextWorkspaceKey !== prevWorkspaceKey && workspacePaths.length > 0);
    const sessionStartedAtMs = sessionChanged
      ? nowMs
      : Number(prev.sessionStartedAtMs || nowMs);

    const hookEvent = payload.hookEventName || payload.hook_event_name || prev.hookEventName || '';
    const taskStartedAtMs =
      sessionChanged ||
      (hookEvent === 'PreInvocation' && prev.hookEventName === 'Stop') ||
      !prev.taskStartedAtMs
        ? nowMs
        : Number(prev.taskStartedAtMs);

    const surface =
      process.env.ANTIGRAVITY_CLI || process.env.AGY_CLI
        ? 'CLI'
        : process.env.VSCODE_PID || process.env.TERM_PROGRAM === 'vscode'
          ? 'IDE'
          : prev.surface || 'Desktop';

    const next = {
      conversationId: nextConversationId,
      hookEventName: hookEvent,
      surface,
      workspacePaths,
      cwd: payload.cwd || prev.cwd || '',
      transcriptPath: payload.transcriptPath || payload.transcript_path || prev.transcriptPath || '',
      modelName:
        (payload.modelName && payload.modelName !== 'auto' ? payload.modelName : '') ||
        (payload.model_name && payload.model_name !== 'auto' ? payload.model_name : '') ||
        prev.modelName ||
        '',
      terminationReason:
        payload.hookEventName === 'Stop'
          ? String(payload.terminationReason || payload.termination_reason || '')
          : '',
      error:
        payload.hookEventName === 'Stop'
          ? String(payload.error || '')
          : '',
      fullyIdle:
        payload.hookEventName === 'Stop'
          ? payload.fullyIdle !== false
          : false,
      sessionStartedAtMs,
      taskStartedAtMs,
      updatedAtMs: nowMs,
    };

    writeJsonAtomicSync(statePath, next);
  } catch {
    // Always fail open so hooks never block Antigravity
  }
  exitFailOpen();
}

void main();
