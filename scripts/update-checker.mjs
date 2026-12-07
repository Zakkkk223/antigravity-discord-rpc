import { readJsonSyncSafe, writeJsonAtomic } from '../shared/store.mjs';

export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

export function parseSemver(raw) {
  const clean = String(raw || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return [parts[0], parts[1], parts[2]];
}

export function isNewerVersion(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export function parseGitHubRepoSlug(repoField) {
  const raw =
    typeof repoField === 'string'
      ? repoField
      : repoField && typeof repoField === 'object'
        ? String(repoField.url || '')
        : '';
  const m = raw.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/|$)/i);
  if (!m) return '';
  const owner = m[1];
  const repo = m[2];
  if (owner.includes('<') || repo.includes('<') || owner.toLowerCase() === 'your-username') {
    return '';
  }
  return `${owner}/${repo}`;
}

export async function checkForPluginUpdate({
  currentVersion,
  repoField,
  cachePath,
  enabled = true,
  nowMs = Date.now(),
  intervalMs = UPDATE_CHECK_INTERVAL_MS,
  fetchFn = globalThis.fetch,
} = {}) {
  const slug = parseGitHubRepoSlug(repoField);
  if (!enabled || !slug) {
    return {
      enabled: Boolean(enabled),
      configured: Boolean(slug),
      currentVersion: String(currentVersion || '1.0.0'),
      latestVersion: '',
      updateAvailable: false,
      releaseUrl: '',
    };
  }

  const cached = readJsonSyncSafe(cachePath, null);
  if (
    cached &&
    cached.repoSlug === slug &&
    Number(cached.checkedAtMs || 0) > 0 &&
    nowMs - Number(cached.checkedAtMs) < intervalMs
  ) {
    const latest = String(cached.latestVersion || '');
    return {
      enabled: true,
      configured: true,
      currentVersion: String(currentVersion || '1.0.0'),
      latestVersion: latest,
      updateAvailable: isNewerVersion(latest, currentVersion),
      releaseUrl: String(cached.releaseUrl || `https://github.com/${slug}/releases/latest`),
    };
  }

  if (typeof fetchFn !== 'function') {
    return {
      enabled: true,
      configured: true,
      currentVersion: String(currentVersion || '1.0.0'),
      latestVersion: '',
      updateAvailable: false,
      releaseUrl: '',
    };
  }

  try {
    const res = await fetchFn(`https://api.github.com/repos/${slug}/releases/latest`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'antigravity-discord-rpc',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      await writeJsonAtomic(cachePath, {
        repoSlug: slug,
        latestVersion: cached?.latestVersion || '',
        releaseUrl: cached?.releaseUrl || `https://github.com/${slug}/releases`,
        checkedAtMs: nowMs,
      }).catch(() => {});
      const prevLatest = String(cached?.latestVersion || '');
      return {
        enabled: true,
        configured: true,
        currentVersion: String(currentVersion || '1.0.0'),
        latestVersion: prevLatest,
        updateAvailable: isNewerVersion(prevLatest, currentVersion),
        releaseUrl: String(cached?.releaseUrl || `https://github.com/${slug}/releases`),
      };
    }

    const data = await res.json();
    const latestVersion = String(data?.tag_name || '').trim().replace(/^v/i, '');
    const releaseUrl = String(data?.html_url || `https://github.com/${slug}/releases/latest`);

    await writeJsonAtomic(cachePath, {
      repoSlug: slug,
      latestVersion,
      releaseUrl,
      checkedAtMs: nowMs,
    }).catch(() => {});

    return {
      enabled: true,
      configured: true,
      currentVersion: String(currentVersion || '1.0.0'),
      latestVersion,
      updateAvailable: isNewerVersion(latestVersion, currentVersion),
      releaseUrl,
    };
  } catch {
    const prevLatest = String(cached?.latestVersion || '');
    return {
      enabled: true,
      configured: true,
      currentVersion: String(currentVersion || '1.0.0'),
      latestVersion: prevLatest,
      updateAvailable: isNewerVersion(prevLatest, currentVersion),
      releaseUrl: String(cached?.releaseUrl || ''),
    };
  }
}
