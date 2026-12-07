import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const GIT_CACHE_TTL_MS = 5000;
const gitCache = new Map();

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host || !host.includes('.')) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return true;
  }
  return false;
}

export function sanitizeButtonUrl(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (isPrivateOrLocalHost(parsed.hostname)) return '';
    // Never leak embedded credentials / PATs
    parsed.username = '';
    parsed.password = '';
    const cleaned = parsed.toString().replace(/\/+$/, '');
    if (cleaned.length > 512) return '';
    return cleaned;
  } catch {
    return '';
  }
}

export function normalizeGitRemoteUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';

  // SCP-like SSH syntax: git@github.com:owner/repo.git
  const scpMatch = /^(?:[^@\s/]+@)?([a-z0-9.-]+\.[a-z]{2,}):(.+)$/i.exec(raw);
  if (scpMatch && !raw.includes('://')) {
    const host = scpMatch[1];
    const repoPath = scpMatch[2].replace(/^\/+/, '').replace(/\.git$/i, '').replace(/\/+$/, '');
    if (!repoPath) return '';
    return sanitizeButtonUrl(`https://${host}/${repoPath}`);
  }

  // Standard URLs: https://..., http://..., ssh://..., git://...
  let candidate = raw;
  if (/^(ssh|git):\/\//i.test(candidate)) {
    candidate = candidate.replace(/^(ssh|git):\/\//i, 'https://');
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (isPrivateOrLocalHost(parsed.hostname)) return '';
    // Strip credentials, non-standard ssh ports (e.g. :22), query/hash, and trailing .git
    parsed.username = '';
    parsed.password = '';
    if (parsed.port === '22') parsed.port = '';
    parsed.search = '';
    parsed.hash = '';
    parsed.pathname = parsed.pathname.replace(/\.git$/i, '').replace(/\/+$/, '');
    if (!parsed.pathname || parsed.pathname === '/') return '';
    const cleaned = parsed.toString().replace(/\/+$/, '');
    return cleaned.length <= 512 ? cleaned : '';
  } catch {
    return '';
  }
}

function findGitDirs(startDir, maxDepth = 6) {
  let cur = path.resolve(startDir);
  for (let depth = 0; depth <= maxDepth; depth++) {
    const dotGit = path.join(cur, '.git');
    try {
      if (existsSync(dotGit)) {
        const st = statSync(dotGit);
        if (st.isDirectory()) {
          return { gitDir: dotGit, commonDir: dotGit, isWorktree: false };
        }
        if (st.isFile()) {
          const content = readFileSync(dotGit, 'utf8').trim();
          const m = /^gitdir:\s*(.+)$/im.exec(content);
          if (m) {
            const gitDir = path.resolve(cur, m[1].trim());
            let commonDir = gitDir;
            let isWorktree = false;
            const commonFile = path.join(gitDir, 'commondir');
            if (existsSync(commonFile)) {
              const relCommon = readFileSync(commonFile, 'utf8').trim();
              if (relCommon) {
                commonDir = path.resolve(gitDir, relCommon);
                isWorktree = path.resolve(commonDir) !== path.resolve(gitDir);
              }
            }
            return { gitDir, commonDir, isWorktree };
          }
        }
      }
    } catch {
      // Permission denied or invalid path
    }
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return null;
}

export function parseGitHead(headContent) {
  const line = String(headContent || '').split(/\r?\n/)[0]?.trim() || '';
  if (!line) return '';
  if (line.startsWith('ref:')) {
    const ref = line.slice(4).trim();
    return ref.replace(/^refs\/heads\//, '').replace(/^refs\/tags\//, 'tag:').trim();
  }
  if (/^[0-9a-f]{7,64}$/i.test(line)) {
    return line.slice(0, 7);
  }
  return '';
}

export function parseOriginUrlFromGitConfig(configContent) {
  const lines = String(configContent || '').split(/\r?\n/);
  let inOrigin = false;
  let fallbackUrl = '';
  let inAnyRemote = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const secMatch = /^\[([^\]]+)\]$/.exec(line);
    if (secMatch) {
      const header = secMatch[1].trim();
      inOrigin = /^remote\s+"origin"$/i.test(header);
      inAnyRemote = /^remote\s+"[^"]+"$/i.test(header);
      continue;
    }
    if (inOrigin || (inAnyRemote && !fallbackUrl)) {
      const kv = /^url\s*=\s*(.+)$/i.exec(line);
      if (kv) {
        const val = kv[1].trim();
        if (inOrigin) return val;
        if (!fallbackUrl) fallbackUrl = val;
      }
    }
  }
  return fallbackUrl;
}

export function detectGitOperation(gitDir) {
  if (!gitDir) return '';
  try {
    if (existsSync(path.join(gitDir, 'rebase-merge')) || existsSync(path.join(gitDir, 'rebase-apply'))) {
      return 'rebasing';
    }
    if (existsSync(path.join(gitDir, 'MERGE_HEAD'))) {
      return 'merging';
    }
    if (existsSync(path.join(gitDir, 'CHERRY_PICK_HEAD'))) {
      return 'cherry-picking';
    }
    if (existsSync(path.join(gitDir, 'REVERT_HEAD'))) {
      return 'reverting';
    }
  } catch {
    // Ignore permission errors
  }
  return '';
}

export function buildRepoFileUrl(repoUrl, branch, workspaceDir, targetFilePath) {
  const cleanRepo = sanitizeButtonUrl(repoUrl);
  const cleanBranch = String(branch || '').trim();
  if (!cleanRepo || !cleanBranch || !workspaceDir || !targetFilePath) return '';
  if (cleanBranch.startsWith('tag:')) return '';
  try {
    const rawRoot = String(workspaceDir).replace(/^file:\/\/\//i, '');
    const rawFile = String(targetFilePath).replace(/^file:\/\/\//i, '');
    const pImpl = /^[a-z]:[\\/]|\\/i.test(rawRoot) || /^[a-z]:[\\/]|\\/i.test(rawFile) ? path.win32 : path;
    const absRoot = pImpl.resolve(rawRoot);
    const absFile = pImpl.resolve(rawFile);
    const rel = pImpl.relative(absRoot, absFile);
    if (!rel || rel.startsWith('..') || pImpl.isAbsolute(rel)) return '';
    const relPosix = rel
      .split(pImpl.sep)
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    if (!relPosix) return '';

    const parsed = new URL(cleanRepo);
    const host = parsed.hostname.toLowerCase();
    const encodedBranch = cleanBranch
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    let url = '';
    if (host.includes('gitlab')) {
      url = `${cleanRepo}/-/blob/${encodedBranch}/${relPosix}`;
    } else if (host.includes('bitbucket')) {
      url = `${cleanRepo}/src/${encodedBranch}/${relPosix}`;
    } else if (host.includes('github') || host.includes('codeberg') || host.includes('gitea')) {
      url = `${cleanRepo}/blob/${encodedBranch}/${relPosix}`;
    }
    return url && url.length <= 256 ? url : '';
  } catch {
    return '';
  }
}

function readGitRefSha(commonDir, refPath) {
  if (!commonDir || !refPath) return '';
  try {
    const loosePath = path.join(commonDir, ...refPath.split('/'));
    if (existsSync(loosePath)) {
      const sha = readFileSync(loosePath, 'utf8').trim();
      if (/^[0-9a-f]{40,64}$/i.test(sha)) return sha.toLowerCase();
    }
    const packedPath = path.join(commonDir, 'packed-refs');
    if (existsSync(packedPath)) {
      const lines = readFileSync(packedPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        if (!line || line.startsWith('#') || line.startsWith('^')) continue;
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 2 && parts[1] === refPath && /^[0-9a-f]{40,64}$/i.test(parts[0])) {
          return parts[0].toLowerCase();
        }
      }
    }
  } catch {
    // Ignore read errors
  }
  return '';
}

export function detectUnpushedCommits(commonDir, branch) {
  const cleanBranch = String(branch || '').trim();
  if (!commonDir || !cleanBranch || cleanBranch.startsWith('tag:')) return false;
  const localSha = readGitRefSha(commonDir, `refs/heads/${cleanBranch}`);
  if (!localSha) return false;
  const remoteSha = readGitRefSha(commonDir, `refs/remotes/origin/${cleanBranch}`);
  if (!remoteSha) return false;
  return localSha !== remoteSha;
}

export function readWorkspaceGitInfo(workspaceDir, { nowMs = Date.now(), skipCache = false } = {}) {
  const empty = { branch: '', repoUrl: '', operation: '', isWorktree: false, hasUnpushed: false };
  const cleaned = String(workspaceDir || '').replace(/^file:\/\/\//i, '').trim();
  if (!cleaned) return empty;

  const cacheKey = path.resolve(cleaned);
  if (!skipCache) {
    const cached = gitCache.get(cacheKey);
    if (cached && nowMs - cached.checkedAtMs < GIT_CACHE_TTL_MS) {
      return cached.value;
    }
  }

  let value = empty;
  try {
    if (existsSync(cacheKey)) {
      const dirs = findGitDirs(cacheKey);
      if (dirs) {
        let branch = '';
        const headPath = path.join(dirs.gitDir, 'HEAD');
        if (existsSync(headPath)) {
          branch = parseGitHead(readFileSync(headPath, 'utf8'));
        }
        const operation = detectGitOperation(dirs.gitDir);
        const hasUnpushed = detectUnpushedCommits(dirs.commonDir, branch);
        let repoUrl = '';
        const cfgCandidates = [path.join(dirs.commonDir, 'config'), path.join(dirs.gitDir, 'config')];
        for (const cfgPath of cfgCandidates) {
          if (existsSync(cfgPath)) {
            const rawRemote = parseOriginUrlFromGitConfig(readFileSync(cfgPath, 'utf8'));
            repoUrl = normalizeGitRemoteUrl(rawRemote);
            if (repoUrl) break;
          }
        }
        value = { branch, repoUrl, operation, isWorktree: Boolean(dirs.isWorktree), hasUnpushed };
      }
    }
  } catch {
    value = empty;
  }

  if (!skipCache) {
    if (gitCache.size > 32) gitCache.clear();
    gitCache.set(cacheKey, { checkedAtMs: nowMs, value });
  }
  return value;
}
