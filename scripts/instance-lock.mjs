import { unlinkSync } from 'node:fs';
import { readJsonSyncSafe, writeJsonAtomicSync } from '../shared/store.mjs';

export const DEFAULT_LEASE_TTL_MS = 15_000;

export function isProcessAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  if (num === process.pid) return true;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * Cooperative lease guard preventing multiple Antigravity surfaces
 * (Desktop + IDE + CLI) from overwriting each other on Discord IPC.
 */
export function tryAcquireOrRenewLease(
  leasePath,
  {
    pid = process.pid,
    nowMs = Date.now(),
    ttlMs = DEFAULT_LEASE_TTL_MS,
    isPidAliveFn = isProcessAlive,
  } = {}
) {
  const current = readJsonSyncSafe(leasePath, null);
  if (current && typeof current === 'object') {
    const holderPid = Number(current.pid || 0);
    const updatedAtMs = Number(current.updatedAtMs || 0);
    const isFresh = updatedAtMs > 0 && nowMs - updatedAtMs < ttlMs;

    if (holderPid && holderPid !== pid && isFresh && isPidAliveFn(holderPid)) {
      return {
        isOwner: false,
        holderPid,
        acquiredAtMs: Number(current.acquiredAtMs || updatedAtMs),
      };
    }
  }

  const sameOwner = current && Number(current.pid) === pid;
  const acquiredAtMs = sameOwner
    ? Number(current.acquiredAtMs || nowMs)
    : nowMs;

  writeJsonAtomicSync(leasePath, {
    pid,
    acquiredAtMs,
    updatedAtMs: nowMs,
  });

  return {
    isOwner: true,
    holderPid: pid,
    acquiredAtMs,
  };
}

export function releaseLease(leasePath, pid = process.pid) {
  const current = readJsonSyncSafe(leasePath, null);
  if (!current || Number(current.pid) !== pid) return false;
  try {
    unlinkSync(leasePath);
    return true;
  } catch {
    return false;
  }
}
