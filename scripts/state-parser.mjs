import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_ASSET_KEYS,
  PRESET_OVERRIDES,
  VALID_ACTIVITY_TYPES,
  VALID_LOGO_VARIANTS,
  VALID_STATUS_DISPLAY_TYPES,
  VALID_TIMER_MODES,
} from '../shared/store.mjs';
import { buildRepoFileUrl, readWorkspaceGitInfo, sanitizeButtonUrl } from './git-info.mjs';
import { detectWorkspaceTechStack } from './stack-detector.mjs';

const MAX_TAIL_BYTES = 48 * 1024;
const MAX_TURN_SCAN_BYTES = 4 * 1024 * 1024;
const IDLE_THRESHOLD_MS = 120 * 1000;
let turnCountCache = { key: '', count: 0 };

const EXTENSION_LANGUAGE_MAP = Object.freeze({
  '.ts': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.jsx': 'React',
  '.py': 'Python',
  '.pyi': 'Python',
  '.rs': 'Rust',
  '.go': 'Go',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.kts': 'Kotlin',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.cc': 'C++',
  '.cxx': 'C++',
  '.hpp': 'C++',
  '.c': 'C',
  '.h': 'C',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.swift': 'Swift',
  '.dart': 'Dart',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.html': 'HTML',
  '.htm': 'HTML',
  '.css': 'CSS',
  '.scss': 'CSS',
  '.sass': 'CSS',
  '.less': 'CSS',
  '.sql': 'SQL',
  '.sh': 'Shell',
  '.bash': 'Shell',
  '.zsh': 'Shell',
  '.ps1': 'PowerShell',
  '.psm1': 'PowerShell',
  '.json': 'JSON',
  '.jsonc': 'JSON',
  '.yml': 'YAML',
  '.yaml': 'YAML',
  '.toml': 'TOML',
  '.md': 'Markdown',
  '.mdx': 'Markdown',
  '.gd': 'GDScript',
  '.lua': 'Lua',
  '.zig': 'Zig',
  '.ex': 'Elixir',
  '.exs': 'Elixir',
  '.r': 'R',
});

const BASENAME_LANGUAGE_MAP = Object.freeze({
  dockerfile: 'Docker',
  makefile: 'Makefile',
  'cmakelists.txt': 'CMake',
});

const GENERIC_FILENAMES = new Set([
  'index.js',
  'index.mjs',
  'index.cjs',
  'index.ts',
  'index.tsx',
  'index.jsx',
  'index.html',
  'index.css',
  'page.tsx',
  'page.jsx',
  'page.ts',
  'page.js',
  'layout.tsx',
  'layout.jsx',
  'route.ts',
  'route.js',
  'loading.tsx',
  'error.tsx',
  'mod.rs',
  '__init__.py',
  'main.go',
  'main.rs',
  'main.py',
]);

const anyPath = (p) => (/^[a-z]:[\\/]|\\/i.test(String(p || '')) ? path.win32 : path);
const anyBasename = (p) => anyPath(p).basename(String(p || ''));
const anyDirname = (p) => anyPath(p).dirname(String(p || ''));

export function isSensitiveFileName(fileName, filePath = '') {
  const base = anyBasename(String(fileName || filePath || '').trim()).toLowerCase();
  if (!base) return false;
  if (
    base === '.env' ||
    base.startsWith('.env.') ||
    base.endsWith('.env') ||
    base === '.npmrc' ||
    base === '.netrc' ||
    base === '.pypirc' ||
    base === 'htpasswd' ||
    base === '.htpasswd' ||
    base === 'shadow'
  ) {
    return true;
  }
  if (/\.(pem|key|p12|pfx|jks|keystore)$/i.test(base)) return true;
  if (/^id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/i.test(base)) return true;
  if (/(^|[._-])(secret|secrets|credential|credentials|service[-_]account)([._-]|$)/i.test(base)) {
    return true;
  }
  return false;
}

export function extractParentFolder(filePath, workspaceDir = '') {
  const cleanFile = String(filePath || '').replace(/^file:\/\/\//i, '').trim();
  if (!cleanFile) return '';
  const dir = anyDirname(cleanFile);
  if (!dir || dir === '.' || dir === cleanFile) return '';
  const parent = anyBasename(dir);
  if (!parent || parent === '.' || /^[a-z]:$/i.test(parent)) return '';
  const wsBase = workspaceDir ? anyBasename(String(workspaceDir).replace(/[\\/]+$/, '')) : '';
  if (wsBase && parent.toLowerCase() === wsBase.toLowerCase()) return '';
  return parent;
}

export function formatDisplayFileName(fileName, filePath = '', workspaceDir = '') {
  const cleanName = String(fileName || '').trim();
  if (!cleanName) return '';
  if (!GENERIC_FILENAMES.has(cleanName.toLowerCase())) return cleanName;
  const parent = extractParentFolder(filePath, workspaceDir);
  if (!parent || /^(src|lib|dist|build|out)$/i.test(parent)) return cleanName;
  return `${parent}/${cleanName}`;
}

export function classifyFileRole(fileName, filePath = '') {
  const base = anyBasename(String(fileName || filePath || '').trim()).toLowerCase();
  const normPath = String(filePath || '').replace(/\\/g, '/').toLowerCase();
  if (!base) return null;
  if (
    /\.(test|spec)\.[a-z0-9]+$/i.test(base) ||
    /_test\.go$/i.test(base) ||
    /^test_.*\.py$/i.test(base)
  ) {
    return { edit: 'Writing Tests', read: 'Reading Tests' };
  }
  if (normPath.includes('/.github/workflows/') && /\.(yml|yaml)$/i.test(base)) {
    return { edit: 'Editing CI/CD', read: 'Reading CI/CD' };
  }
  if (base === 'readme.md' || (normPath.includes('/docs/') && /\.(md|mdx)$/i.test(base))) {
    return { edit: 'Writing Docs', read: 'Reading Docs' };
  }
  if (
    base === 'package.json' ||
    base === 'cargo.toml' ||
    base === 'pyproject.toml' ||
    base === 'go.mod' ||
    base === 'pubspec.yaml' ||
    base === 'gemfile' ||
    base === 'composer.json'
  ) {
    return { edit: 'Editing Dependencies', read: 'Reading Dependencies' };
  }
  if (/\.sql$/i.test(base) || normPath.includes('/migrations/')) {
    return { edit: 'Editing Database Schema', read: 'Reading Database Schema' };
  }
  return null;
}

export function detectLanguageFromFileName(fileName) {
  const base = anyBasename(String(fileName || '').trim()).toLowerCase();
  if (!base) return '';
  if (BASENAME_LANGUAGE_MAP[base]) return BASENAME_LANGUAGE_MAP[base];
  const ext = path.extname(base);
  return (ext && EXTENSION_LANGUAGE_MAP[ext]) || '';
}

export function truncateDiscord(text, maxLen = 128) {
  const s = String(text || '').replace(/[\r\n]+/g, ' ').trim();
  if (!s) return '';
  if (s.length <= maxLen) return s;
  return s.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…';
}

export function extractModelEffort(rawModel) {
  const raw = String(rawModel || '').trim().toLowerCase();
  if (!raw || raw === 'auto') return '';
  const suffixMatch = raw.match(/(?:-(?:xhigh|high|medium|low|fast|thinking|tiered|preview(?:-\d{2}-\d{2}|-\d{8})?))+$/i);
  if (!suffixMatch) return '';
  const tail = suffixMatch[0].toLowerCase();
  if (tail.includes('-xhigh')) return 'XHigh';
  if (tail.includes('-high')) return 'High';
  if (tail.includes('-medium')) return 'Medium';
  if (tail.includes('-low')) return 'Low';
  if (tail.includes('-thinking')) return 'Thinking';
  if (tail.includes('-fast')) return 'Fast';
  return '';
}

export function formatModelName(rawModel) {
  const raw = String(rawModel || '').trim();
  if (!raw || raw.toLowerCase() === 'auto') return '';
  // Strip chained trailing effort/routing/preview suffixes (e.g. -tiered-xhigh, -thinking-high, -preview-06-05)
  const cleaned = raw
    .replace(/^(models\/)/i, '')
    .replace(/(?:-(?:xhigh|high|medium|low|fast|thinking|tiered|preview(?:-\d{2}-\d{2}|-\d{8})?))+$/i, '')
    .trim();

  const lower = cleaned.toLowerCase();
  if (lower.startsWith('gemini-')) {
    const parts = cleaned.split(/[-_]+/).filter(Boolean);
    return parts
      .map((p) => {
        if (/^\d+(\.\d+)*$/.test(p)) return p;
        return p.charAt(0).toUpperCase() + p.slice(1);
      })
      .join(' ');
  }
  if (lower.startsWith('claude-')) {
    const parts = cleaned.split(/[-_]+/).filter(Boolean);
    return parts
      .map((p) => (/^\d+(\.\d+)*$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
      .join(' ');
  }
  if (lower.startsWith('gpt-')) {
    return cleaned.replace(/^gpt-/i, 'GPT-');
  }
  return cleaned
    .split(/[-_]+/)
    .filter(Boolean)
    .map((p) => (/^\d+(\.\d+)*$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

export function extractWorkspaceDir(state) {
  const candidates = [];
  if (Array.isArray(state?.workspacePaths)) {
    candidates.push(...state.workspacePaths);
  }
  if (state?.cwd) {
    candidates.push(state.cwd);
  }
  for (const raw of candidates) {
    const cleaned = String(raw || '').replace(/^file:\/\/\//i, '').replace(/[\\/]+$/, '').trim();
    if (!cleaned) continue;
    const base = anyBasename(cleaned);
    // Ignore generic OS root or user profile root as a "workspace"
    if (!base || base === '.' || /^[a-z]:$/i.test(base)) continue;
    return cleaned;
  }
  return '';
}

export function extractAllWorkspaceNames(state) {
  const out = [];
  const seen = new Set();
  const candidates = [];
  if (Array.isArray(state?.workspacePaths)) {
    candidates.push(...state.workspacePaths);
  }
  if (candidates.length === 0 && state?.cwd) {
    candidates.push(state.cwd);
  }
  for (const raw of candidates) {
    const cleaned = String(raw || '').replace(/^file:\/\/\//i, '').replace(/[\\/]+$/, '').trim();
    if (!cleaned) continue;
    const base = anyBasename(cleaned);
    if (!base || base === '.' || /^[a-z]:$/i.test(base)) continue;
    const lower = base.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(base);
  }
  return out;
}

export function extractWorkspaceName(state) {
  const dir = extractWorkspaceDir(state);
  return dir ? anyBasename(dir) : '';
}

export function formatContextTokens(tokens) {
  const n = Number(tokens || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (n >= 1_000) {
    return `${Math.round(n / 1_000)}k`;
  }
  return String(Math.round(n));
}

export function formatCachePercent(pct) {
  const n = Number(pct || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${Math.min(100, Math.round(n))}% cache`;
}

export function formatSessionStats({ turnCount = 0, contextTokens = 0, cacheHitPercent = 0, includeCache = false } = {}) {
  const parts = [];
  if (Number(turnCount) > 0) parts.push(`Turn ${Math.round(Number(turnCount))}`);
  const ctxLabel = formatContextTokens(contextTokens);
  if (ctxLabel) parts.push(`${ctxLabel} ctx`);
  if (includeCache) {
    const cacheLabel = formatCachePercent(cacheHitPercent);
    if (cacheLabel) parts.push(cacheLabel);
  }
  return parts.join(' · ');
}

function unquoteArg(val) {
  const s = String(val ?? '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

function extractFileInfoFromToolCall(toolCall) {
  const empty = { fileName: '', filePath: '' };
  if (!toolCall || typeof toolCall !== 'object') return empty;
  const args = toolCall.args || {};
  const direct = args.Path || args.path || args.TargetFile || args.AbsolutePath || args.FilePath;
  if (direct) {
    const p = unquoteArg(direct);
    if (p) return { fileName: anyBasename(p), filePath: p };
  }
  // Handle agy-fast apply_edits / quick_outline / read_slices
  if (args.edits) {
    const raw = unquoteArg(args.edits);
    try {
      const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(arr) && arr[0]?.path) {
        const p = String(arr[0].path);
        return { fileName: anyBasename(p), filePath: p };
      }
    } catch {
      const m = String(raw).match(/"path"\s*:\s*"([^"]+)"/);
      if (m) return { fileName: anyBasename(m[1]), filePath: m[1] };
    }
  }
  if (args.paths) {
    const raw = unquoteArg(args.paths);
    try {
      const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(arr) && arr[0]) {
        const p = String(arr[0]);
        return { fileName: anyBasename(p), filePath: p };
      }
    } catch {
      const m = String(raw).match(/"([^"]+\.[a-z0-9]{1,8})"/i);
      if (m) return { fileName: anyBasename(m[1]), filePath: m[1] };
    }
  }
  return empty;
}

function classifyMcpServerLabel(rawServer) {
  const s = String(rawServer || '').trim().toLowerCase();
  if (!s || s.startsWith('agy-fast')) return '';
  if (s.includes('datagrip') || s.includes('postgres') || s.includes('mysql') || s.includes('sqlite') || s.includes('supabase')) {
    return s.includes('datagrip') ? 'Querying Database (DataGrip)' : 'Querying Database';
  }
  if (s.includes('packet-tracer')) return 'Configuring Network (Packet Tracer)';
  if (s.includes('figma')) return 'Inspecting Design (Figma)';
  if (s.includes('canva')) return 'Designing in Canva';
  if (s.includes('github')) return 'Working with GitHub';
  if (s.includes('classroom')) return 'Browsing Google Classroom';
  if (s.includes('gemini-api')) return 'Reading Gemini API Docs';
  if (s.includes('cloudflare')) return 'Managing Cloud (Cloudflare)';
  if (s.includes('netlify')) return 'Managing Cloud (Netlify)';
  if (s.includes('vercel')) return 'Managing Cloud (Vercel)';
  if (s.includes('chrome-devtools') || s.includes('playwright') || s.includes('puppeteer')) {
    return 'Debugging in Browser';
  }
  const pretty = s
    .replace(/_(server|mcp|host|daemon)$/i, '')
    .split(/[-_]+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return pretty ? `Using MCP · ${pretty}` : 'Using MCP tool';
}

function extractSkillNameFromPath(filePath) {
  const raw = String(filePath || '').trim();
  if (!raw) return '';
  const m = /[\\/]skills[\\/]([^\\/]+)[\\/]skill\.md$/i.exec(raw);
  return m ? m[1].trim() : '';
}

function classifyArtifactAction(fileName, filePath, hasArtifactMeta) {
  const lower = String(fileName || '').toLowerCase();
  const inBrainDir = /[\\/]brain[\\/][^\\/]+[\\/]/i.test(String(filePath || ''));
  if (!hasArtifactMeta && !inBrainDir) return '';
  if (lower === 'implementation_plan.md') return 'Drafting Implementation Plan';
  if (lower === 'walkthrough.md') return 'Writing Walkthrough';
  if (lower === 'task.md') return 'Updating Task Plan';
  if (hasArtifactMeta) return 'Drafting Artifact';
  return '';
}

export function classifyTerminalIntent(toolCall) {
  if (!toolCall || typeof toolCall !== 'object') return 'Running terminal command';
  const args = toolCall.args || {};
  const parts = [
    unquoteArg(args.CommandLine || ''),
    unquoteArg(args.command || ''),
    unquoteArg(args.toolSummary || ''),
    typeof args.commands === 'string' ? args.commands : JSON.stringify(args.commands || ''),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (!parts) return 'Running terminal command';

  if (/\bagy\s+plugin\b/.test(parts)) return 'Managing Antigravity Plugins';
  if (/\b(node\s+--test|npm\s+(run\s+)?test|pnpm\s+test|yarn\s+test|vitest|jest|pytest|cargo\s+test|go\s+test|dotnet\s+test|phpunit|rspec|unit\s+test)\b/.test(parts)) {
    return 'Running Tests';
  }
  if (/\b(npm\s+run\s+build|pnpm\s+build|yarn\s+build|vite\s+build|next\s+build|tsc\b|cargo\s+build|go\s+build|dotnet\s+build|gradle\s+build|mvn\s+(package|compile))\b/.test(parts)) {
    return 'Building Project';
  }
  if (/\b(git\s+(push|pull|fetch|commit|rebase|merge|checkout|switch|cherry-pick)|gh\s+(pr|release|issue))\b/.test(parts)) {
    return 'Syncing with Git';
  }
  if (/\b(npm\s+(i|install|ci)|pnpm\s+(i|install|add)|yarn\s+(add|install)|pip\s+install|uv\s+(pip|sync|add)|cargo\s+add|winget\s+install|brew\s+install)\b/.test(parts)) {
    return 'Installing Dependencies';
  }
  if (/\b(docker|podman|kubectl|helm|terraform)\b/.test(parts)) {
    return 'Managing Containers';
  }
  if (/\b(eslint|prettier|biome|ruff|black|flake8|mypy|clippy|rustfmt|golangci-lint)\b/.test(parts)) {
    return 'Linting & Formatting';
  }
  if (/\b(npm\s+run\s+dev|pnpm\s+dev|yarn\s+dev|vite\b|next\s+dev|uvicorn|gunicorn|flask\s+run|cargo\s+run|nodemon)\b/.test(parts)) {
    return 'Starting Dev Server';
  }
  return 'Running terminal command';
}

export function detectSlashCommandMode(userContent) {
  const raw = String(userContent || '');
  const reqMatch = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i.exec(raw);
  const body = (reqMatch ? reqMatch[1] : raw).trim();
  const cmdMatch = /^\/([a-z0-9-]+)\b/i.exec(body);
  if (!cmdMatch) return '';
  const cmd = cmdMatch[1].toLowerCase();
  const modeMap = {
    plan: 'Planning Mode',
    boost: 'Boost Mode',
    goal: 'Goal Mode',
    'grill-me': 'Design Interview',
    teamwork: 'Teamwork Mode',
    swarm: 'Swarm Mode',
    caveman: 'Caveman Mode',
    compact: 'Compacting Context',
  };
  return modeMap[cmd] || '';
}

export function classifyToolAction(toolCall) {
  if (!toolCall || typeof toolCall !== 'object') {
    return {
      category: 'thinking',
      fileName: '',
      filePath: '',
      roleName: '',
      mcpLabel: '',
      skillName: '',
      artifactLabel: '',
      waiting: false,
    };
  }
  const name = String(toolCall.name || '').toLowerCase();
  const { fileName, filePath } = extractFileInfoFromToolCall(toolCall);
  const hasArtifactMeta = Boolean(toolCall.args?.ArtifactMetadata);

  if (name === 'ask_question' || name === 'ask_custom_permission') {
    return { category: 'waiting', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: true };
  }
  if (name === 'write_file' && String(toolCall.args?.ArtifactMetadata || '').includes('"RequestFeedback":true')) {
    return { category: 'waiting_plan', fileName, filePath, roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: true };
  }
  if (name === 'edit_file' || name === 'write_file' || name.includes('apply_edits')) {
    const artifactLabel = classifyArtifactAction(fileName, filePath, hasArtifactMeta);
    if (artifactLabel) {
      return { category: 'artifact', fileName, filePath, roleName: '', mcpLabel: '', skillName: '', artifactLabel, waiting: false };
    }
    return { category: 'editing', fileName, filePath, roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'read_file' || name.includes('quick_outline') || name.includes('read_slices')) {
    const skillName = extractSkillNameFromPath(filePath);
    if (skillName) {
      return { category: 'skill', fileName, filePath, roleName: '', mcpLabel: '', skillName, artifactLabel: '', waiting: false };
    }
    return { category: 'reading', fileName, filePath, roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'run_command' || name.includes('run_checks')) {
    return {
      category: 'command',
      fileName: '',
      filePath: '',
      roleName: '',
      mcpLabel: '',
      skillName: '',
      artifactLabel: '',
      commandIntent: classifyTerminalIntent(toolCall),
      waiting: false,
    };
  }
  if (name.includes('batch_search') || name === 'grep_search' || name === 'find_by_name') {
    return { category: 'searching_code', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'search_web' || name === 'search_marketplace') {
    return { category: 'searching_web', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'invoke_subagent') {
    const typeName = unquoteArg(toolCall.args?.TypeName || '').toLowerCase();
    const roleName = unquoteArg(toolCall.args?.Role || '').replace(/\s+/g, ' ').trim();
    if (typeName === 'browser') return { category: 'browsing', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
    if (typeName === 'research') return { category: 'subagent_research', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
    if (typeName === 'image-generator') return { category: 'subagent_image', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
    return { category: 'subagent', fileName: '', filePath: '', roleName, mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'swarm') {
    return { category: 'swarm', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'run_workflow') {
    return { category: 'workflow', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'send_message') {
    return { category: 'messaging_agent', fileName: '', filePath: '', roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
  }
  if (name === 'call_mcp_tool') {
    const serverName = unquoteArg(toolCall.args?.ServerName || '');
    const mcpLabel = classifyMcpServerLabel(serverName);
    if (mcpLabel) {
      return { category: 'mcp', fileName: '', filePath: '', roleName: '', mcpLabel, skillName: '', artifactLabel: '', waiting: false };
    }
  }
  if (name.startsWith('mcp_')) {
    const serverToken = name.slice(4).split('_')[0];
    const mcpLabel = classifyMcpServerLabel(serverToken);
    if (mcpLabel) {
      return { category: 'mcp', fileName: '', filePath: '', roleName: '', mcpLabel, skillName: '', artifactLabel: '', waiting: false };
    }
  }
  return { category: 'working', fileName, filePath, roleName: '', mcpLabel: '', skillName: '', artifactLabel: '', waiting: false };
}

function countUserTurnsInText(text) {
  let count = 0;
  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    if (!rawLine || rawLine[0] !== '{') continue;
    // Match top-level entry header only (avoids escaped strings inside content payloads)
    const head = rawLine.slice(0, 180);
    if (head.includes('"type":"USER_INPUT"') || head.includes('"type": "USER_INPUT"')) {
      count += 1;
    }
  }
  return count;
}

function computeSwarmWorkerDelta(toolCall) {
  if (!toolCall || String(toolCall.name || '').toLowerCase() !== 'swarm') return 0;
  const args = toolCall.args || {};
  const action = unquoteArg(args.action || '').toLowerCase();
  if (action === 'add') {
    if (args.tasks) {
      const rawTasks = unquoteArg(args.tasks);
      try {
        const parsed = typeof rawTasks === 'string' ? JSON.parse(rawTasks) : rawTasks;
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
      } catch {
        // Fallback below
      }
    }
    const n = Number(unquoteArg(args.n || ''));
    if (Number.isFinite(n) && n >= 1) return Math.round(n);
    return 1;
  }
  if (action === 'kill') {
    return -1;
  }
  return 0;
}

function parseStepsToolCall(toolCall) {
  if (!toolCall || String(toolCall.name || '').toLowerCase() !== 'update_steps') return null;
  const rawSteps = unquoteArg(toolCall.args?.steps || '');
  try {
    const arr = typeof rawSteps === 'string' ? JSON.parse(rawSteps) : rawSteps;
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const total = arr.length;
    const done = arr.filter((s) => s?.status === 'done').length;
    const inProgressItem = arr.find((s) => s?.status === 'in_progress');
    const inProgress = arr.filter((s) => s?.status === 'in_progress').length;
    const current = Math.min(total, done + (inProgress > 0 ? 1 : 0));
    const activeTitle = inProgressItem?.title ? String(inProgressItem.title).trim() : '';
    return { current, total, done, inProgress, activeTitle };
  } catch {
    return null;
  }
}

export function readTranscriptTailSignals(transcriptPath) {
  const empty = {
    model: '',
    lastToolCall: null,
    lastToolErrored: false,
    lastEventAtMs: 0,
    turnCount: 0,
    contextTokens: 0,
    outputTokens: 0,
    cacheHitPercent: 0,
    swarmActiveWorkers: 0,
    swarmSpawnedTotal: 0,
    parallelSubagents: [],
    agentFocus: '',
    stepProgress: null,
    activeSkill: '',
    activeMode: '',
    lastUserInputAtMs: 0,
  };
  if (!transcriptPath || !existsSync(transcriptPath)) return empty;

  let text = '';
  let fileSize = 0;
  let fileMtimeMs = 0;
  let fd = null;
  try {
    const st = statSync(transcriptPath);
    if (!st.isFile() || st.size === 0) return empty;
    fileSize = st.size;
    fileMtimeMs = st.mtimeMs;
    const readBytes = Math.min(st.size, MAX_TAIL_BYTES);
    const startOffset = Math.max(0, st.size - readBytes);
    const buf = Buffer.alloc(readBytes);
    fd = openSync(transcriptPath, 'r');
    const bytesRead = readSync(fd, buf, 0, readBytes, startOffset);
    text = buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return empty;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {}
    }
  }

  // Count user turns with lightweight stat-keyed cache (0 extra reads when file unchanged)
  let turnCount = 0;
  const cacheKey = `${transcriptPath}:${fileSize}:${fileMtimeMs}`;
  if (turnCountCache.key === cacheKey) {
    turnCount = turnCountCache.count;
  } else {
    try {
      if (fileSize <= MAX_TAIL_BYTES) {
        turnCount = countUserTurnsInText(text);
      } else if (fileSize <= MAX_TURN_SCAN_BYTES) {
        turnCount = countUserTurnsInText(readFileSync(transcriptPath, 'utf8'));
      } else {
        turnCount = countUserTurnsInText(text);
      }
    } catch {
      turnCount = countUserTurnsInText(text);
    }
    turnCountCache = { key: cacheKey, count: turnCount };
  }

  const lines = text.split(/\r?\n/);
  // If we started mid-file, drop the first potentially truncated line
  const startIdx = lines.length > 1 && !text.startsWith('{') ? 1 : 0;

  let model = '';
  let lastToolCall = null;
  let lastToolErrored = false;
  let lastEventAtMs = 0;
  let contextTokens = 0;
  let outputTokens = 0;
  let cacheHitPercent = 0;
  let agentFocus = '';
  let stepProgress = null;
  let activeSkill = '';
  let activeMode = '';
  let lastUserInputAtMs = 0;
  let parallelSubagents = [];
  let sawUserInput = false;
  let sawToolResultAfterLastPlanner = false;
  const plannerEntries = [];

  for (let i = lines.length - 1; i >= startIdx; i--) {
    const line = lines[i].trim();
    if (!line || !line.startsWith('{')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }

    if (!lastEventAtMs && entry.created_at) {
      const ts = Date.parse(entry.created_at);
      if (Number.isFinite(ts)) lastEventAtMs = ts;
    }

    if (!lastToolCall && entry.type === 'GENERIC' && !sawToolResultAfterLastPlanner) {
      sawToolResultAfterLastPlanner = true;
      const content = String(entry.content || '');
      if (
        entry.error ||
        /Command exited with code [1-9]\d*/.test(content) ||
        /^Encountered error in tool execution/m.test(content)
      ) {
        lastToolErrored = true;
      }
    }

    if (!sawUserInput && entry.type === 'USER_INPUT') {
      sawUserInput = true;
      activeMode = detectSlashCommandMode(entry.content || '');
      if (entry.created_at) {
        const ts = Date.parse(entry.created_at);
        if (Number.isFinite(ts)) lastUserInputAtMs = ts;
      }
    }

    if (entry.type === 'PLANNER_RESPONSE') {
      plannerEntries.push(entry);
      if (!model && entry.model) {
        model = String(entry.model);
      }
      if (!contextTokens) {
        const inp = Number(entry.input_tokens || 0);
        const cached = Number(entry.cache_read_tokens || 0);
        const safeInp = Number.isFinite(inp) ? inp : 0;
        const safeCached = Number.isFinite(cached) ? cached : 0;
        const total = safeInp + safeCached;
        if (total > 0) {
          contextTokens = total;
          if (safeCached > 0) {
            cacheHitPercent = Math.min(100, Math.round((safeCached / total) * 100));
          }
        }
      }
      if (!outputTokens) {
        const outTok = Number(entry.output_tokens || 0);
        if (Number.isFinite(outTok) && outTok > 0) outputTokens = outTok;
      }
      if (!lastToolCall && Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0) {
        // Prefer meaningful work tools over status updates (update_focus / update_steps)
        const meaningful = [...entry.tool_calls]
          .reverse()
          .find((tc) => !['update_focus', 'update_steps'].includes(String(tc?.name || '')));
        lastToolCall = meaningful || entry.tool_calls[entry.tool_calls.length - 1];
        const subCalls = entry.tool_calls.filter((tc) => String(tc?.name || '').toLowerCase() === 'invoke_subagent');
        if (subCalls.length >= 2) {
          parallelSubagents = subCalls.map((tc) => ({
            typeName: unquoteArg(tc.args?.TypeName || '').toLowerCase(),
            roleName: unquoteArg(tc.args?.Role || '').replace(/\s+/g, ' ').trim(),
          }));
        }
      }
      if ((!agentFocus || !stepProgress || !activeSkill) && Array.isArray(entry.tool_calls)) {
        for (let t = entry.tool_calls.length - 1; t >= 0; t--) {
          const tc = entry.tool_calls[t];
          const tcName = String(tc?.name || '').toLowerCase();
          if (!agentFocus && tcName === 'update_focus') {
            const focusText = unquoteArg(tc.args?.focus || '').replace(/\s+/g, ' ').trim();
            if (focusText) agentFocus = focusText;
          }
          if (!stepProgress && tcName === 'update_steps') {
            const parsed = parseStepsToolCall(tc);
            if (parsed) stepProgress = parsed;
          }
          if (!activeSkill && tcName === 'read_file') {
            const info = extractFileInfoFromToolCall(tc);
            const sk = extractSkillNameFromPath(info.filePath);
            if (sk) activeSkill = sk;
          }
        }
      }
    }
  }

  // Track active swarm worker count in chronological order across tail planner responses
  let swarmActiveWorkers = 0;
  let swarmSpawnedTotal = 0;
  for (let i = plannerEntries.length - 1; i >= 0; i--) {
    const tcs = plannerEntries[i].tool_calls;
    if (!Array.isArray(tcs)) continue;
    for (const tc of tcs) {
      const delta = computeSwarmWorkerDelta(tc);
      if (delta > 0) {
        swarmActiveWorkers += delta;
        swarmSpawnedTotal += delta;
      } else if (delta < 0) {
        swarmActiveWorkers = Math.max(0, swarmActiveWorkers + delta);
      }
    }
  }

  return {
    model,
    lastToolCall,
    lastToolErrored,
    lastEventAtMs,
    turnCount,
    contextTokens,
    outputTokens,
    cacheHitPercent,
    swarmActiveWorkers,
    swarmSpawnedTotal,
    parallelSubagents,
    agentFocus,
    stepProgress,
    activeSkill,
    activeMode,
    lastUserInputAtMs,
  };
}

function matchesWorkspaceRule(workspaceName, rules) {
  const target = String(workspaceName || '').trim().toLowerCase();
  if (!target) return false;
  for (const rawRule of rules) {
    const rule = String(rawRule || '').trim().toLowerCase();
    if (!rule) continue;
    if (rule.includes('*')) {
      const escaped = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      if (new RegExp(`^${escaped}$`, 'i').test(target)) return true;
    } else if (target === rule) {
      return true;
    }
  }
  return false;
}

export function resolveWorkspacePreset(workspaceName, config = {}) {
  const target = String(workspaceName || '').trim();
  if (!target) return '';
  const presets = config?.workspacePresets;
  if (!presets || typeof presets !== 'object' || Array.isArray(presets)) return '';
  const targetLower = target.toLowerCase();
  for (const [rawKey, rawVal] of Object.entries(presets)) {
    const key = String(rawKey || '').trim().toLowerCase();
    const val = String(rawVal || '').trim().toLowerCase();
    if (!key || !PRESET_OVERRIDES[val]) continue;
    if (key.includes('*')) {
      const escaped = key.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      if (new RegExp(`^${escaped}$`, 'i').test(targetLower)) return val;
    } else if (targetLower === key) {
      return val;
    }
  }
  return '';
}

export function resolveWorkspaceAlias(workspaceName, config = {}) {
  const target = String(workspaceName || '').trim();
  if (!target) return '';
  const aliases = config?.workspaceAliases;
  if (!aliases || typeof aliases !== 'object' || Array.isArray(aliases)) return '';
  const targetLower = target.toLowerCase();
  for (const [rawKey, rawVal] of Object.entries(aliases)) {
    const key = String(rawKey || '').trim().toLowerCase();
    const val = String(rawVal || '').trim();
    if (!key || !val) continue;
    if (key.includes('*')) {
      const escaped = key.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      if (new RegExp(`^${escaped}$`, 'i').test(targetLower)) return val;
    } else if (targetLower === key) {
      return val;
    }
  }
  return '';
}

export function isWorkspaceBlacklisted(workspaceName, config = {}) {
  if (!config?.workspaceBlacklistEnabled || !workspaceName) return false;
  const list = Array.isArray(config.workspaceBlacklist) ? config.workspaceBlacklist : [];
  const mode = config.workspaceFilterMode === 'allowlist' ? 'allowlist' : 'blacklist';
  const matched = list.length > 0 ? matchesWorkspaceRule(workspaceName, list) : false;
  return mode === 'allowlist' ? !matched : matched;
}

export function isWithinQuietHours(config = {}, nowMs = Date.now()) {
  if (!config?.quietHoursEnabled) return false;
  const parseMinutes = (hhmm) => {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const startMin = parseMinutes(config.quietHoursStart);
  const endMin = parseMinutes(config.quietHoursEnd);
  if (startMin === null || endMin === null || startMin === endMin) return false;

  const d = new Date(nowMs);
  const curMin = d.getHours() * 60 + d.getMinutes();
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Overnight window (e.g. 23:00 -> 07:00)
  return curMin >= startMin || curMin < endMin;
}

export function renderStatusTemplate(template, vars = {}) {
  const raw = String(template || '').trim();
  if (!raw) return '';
  let out = raw.replace(/\{([a-z_]+)\}/gi, (_, rawKey) => {
    const key = rawKey.toLowerCase();
    return Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key] ?? '') : '';
  });
  // Clean empty wrappers like "()" or "[]" and stray separators ("· ·", leading/trailing "·" or "-")
  out = out
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/(?:\s*[·|•-]\s*){2,}/g, ' · ')
    .replace(/^\s*[·|•-]\s*|\s*[·|•-]\s*$/g, '')
    .trim();
  return out;
}

export function resolveActivitySnapshot({
  state = null,
  config: rawConfig = {},
  appStartedAtMs = Date.now(),
  nowMs = Date.now(),
  transcriptSignals = null,
  gitInfo = null,
  techStack = null,
} = {}) {
  const safeState = state && typeof state === 'object' ? state : {};
  const signals =
    transcriptSignals ?? readTranscriptTailSignals(safeState.transcriptPath || '');

  const workspaceDir = extractWorkspaceDir(safeState);
  const workspaceName = workspaceDir ? anyBasename(workspaceDir) : '';
  const allWorkspaces = extractAllWorkspaceNames(safeState);
  const appliedWorkspacePreset = resolveWorkspacePreset(workspaceName, rawConfig);
  const config = appliedWorkspacePreset
    ? { ...rawConfig, ...PRESET_OVERRIDES[appliedWorkspacePreset] }
    : rawConfig;
  const workspaceRedacted = isWorkspaceBlacklisted(workspaceName, config);
  const visibleExtraWorkspaces = workspaceRedacted
    ? []
    : allWorkspaces.slice(1).filter((w) => !isWorkspaceBlacklisted(w, config));
  const workspaceAlias = !workspaceRedacted ? resolveWorkspaceAlias(workspaceName, config) : '';
  const displayWorkspaceName = workspaceAlias || workspaceName;
  const multiRootSuffix =
    !workspaceRedacted && visibleExtraWorkspaces.length > 0
      ? ` (+${visibleExtraWorkspaces.length} more)`
      : '';
  const allowFileName = Boolean(config.showFileName !== false && !workspaceRedacted);
  const needsGit = Boolean(
    workspaceDir &&
      !workspaceRedacted &&
      (config.showGitBranch !== false || config.showRepoButton === true || config.clickableLinks === true)
  );
  const resolvedGit =
    gitInfo !== null
      ? {
          branch: String(gitInfo?.branch || ''),
          repoUrl: String(gitInfo?.repoUrl || ''),
          operation: String(gitInfo?.operation || ''),
          isWorktree: Boolean(gitInfo?.isWorktree),
          hasUnpushed: Boolean(gitInfo?.hasUnpushed),
        }
      : needsGit
        ? readWorkspaceGitInfo(workspaceDir, { nowMs })
        : { branch: '', repoUrl: '', operation: '', isWorktree: false, hasUnpushed: false };
  const gitBranch = !workspaceRedacted ? resolvedGit.branch : '';
  const gitOperation = !workspaceRedacted ? resolvedGit.operation : '';
  const gitIsWorktree = !workspaceRedacted && Boolean(resolvedGit.isWorktree);
  const gitHasUnpushed = !workspaceRedacted && Boolean(resolvedGit.hasUnpushed);
  const shortGitBranch = gitBranch ? truncateDiscord(gitBranch, 24) : '';
  const branchWithSync = shortGitBranch ? `${shortGitBranch}${gitHasUnpushed ? '*' : ''}` : '';
  const gitBranchDisplay = branchWithSync
    ? gitOperation
      ? `${branchWithSync} · ${gitOperation}`
      : branchWithSync
    : '';
  const detectedRepoUrl = !workspaceRedacted ? resolvedGit.repoUrl : '';
  const resolvedStack =
    techStack !== null
      ? String(techStack || '')
      : workspaceDir && !workspaceRedacted
        ? detectWorkspaceTechStack(workspaceDir, { nowMs })
        : '';
  const detectedStack = !workspaceRedacted ? resolvedStack : '';
  const rawModel = signals.model || safeState.modelName || '';
  const baseModelLabel = formatModelName(rawModel);
  const modelEffort = extractModelEffort(rawModel);
  const modelLabel =
    config.showEffortTier === true && baseModelLabel && modelEffort
      ? `${baseModelLabel} (${modelEffort})`
      : baseModelLabel;
  const toolInfo = classifyToolAction(signals.lastToolCall);
  const sensitiveFile = isSensitiveFileName(toolInfo.fileName, toolInfo.filePath);
  const displayFileName =
    allowFileName && !sensitiveFile && toolInfo.fileName
      ? formatDisplayFileName(toolInfo.fileName, toolInfo.filePath, workspaceDir)
      : '';
  const activeFolder =
    !workspaceRedacted && !sensitiveFile ? extractParentFolder(toolInfo.filePath, workspaceDir) : '';
  const fileRole = !workspaceRedacted && !sensitiveFile ? classifyFileRole(toolInfo.fileName, toolInfo.filePath) : null;
  const detectedLanguage = !workspaceRedacted && !sensitiveFile ? detectLanguageFromFileName(toolInfo.fileName) : '';
  const swarmActiveWorkers = Math.max(0, Number(signals.swarmActiveWorkers || 0));
  const swarmSpawnedTotal = Math.max(swarmActiveWorkers, Number(signals.swarmSpawnedTotal || 0));
  const parallelSubagents = Array.isArray(signals.parallelSubagents) ? signals.parallelSubagents : [];
  const turnCount = Math.max(0, Number(signals.turnCount || 0));
  const contextTokens = Math.max(0, Number(signals.contextTokens || 0));
  const outputTokens = Math.max(0, Number(signals.outputTokens || 0));
  const cacheHitPercent = Math.max(0, Number(signals.cacheHitPercent || 0));
  const surface = String(safeState.surface || 'Desktop');
  const agentFocus = !workspaceRedacted ? String(signals.agentFocus || '').trim() : '';
  const activeSkill = !workspaceRedacted ? String(toolInfo.skillName || signals.activeSkill || '').trim() : '';
  const activeMode = !workspaceRedacted ? String(signals.activeMode || '').trim() : '';
  const stepProgress = !workspaceRedacted ? signals.stepProgress || null : null;
  const activeStepTitle = stepProgress?.activeTitle ? String(stepProgress.activeTitle).trim() : '';
  const stepProgressLabel =
    stepProgress && stepProgress.total >= 2 && stepProgress.current >= 1
      ? `Step ${stepProgress.current}/${stepProgress.total}`
      : '';
  const customIdleText = String(config.customIdleText || '').trim();
  const customBlockedText = String(config.customBlockedText || '').trim();
  const customWaitingText = String(config.customWaitingText || '').trim();
  const customWorkingText = String(config.customWorkingText || '').trim();
  const idleDetailsText = customIdleText || 'Idle · Ready';
  const blockedDetailsText = customBlockedText || 'Blocked · Needs attention';
  const waitingDetailsText = customWaitingText || 'Waiting for input';
  const thinkingDetailsText = customWorkingText || 'Thinking...';
  const isFreshCompaction = Boolean(
    activeMode === 'Compacting Context' &&
      Number(signals.lastUserInputAtMs || 0) > 0 &&
      Math.max(0, nowMs - Number(signals.lastUserInputAtMs)) < 45_000
  );

  const lastUpdatedMs = Math.max(
    Number(safeState.updatedAtMs || 0),
    Number(signals.lastEventAtMs || 0)
  );
  const ageMs = lastUpdatedMs > 0 ? Math.max(0, nowMs - lastUpdatedMs) : Infinity;

  let badgeState = 'idle';
  let details = idleDetailsText;

  const override = String(config.previewStateOverride || 'auto');
  if (override && override !== 'auto') {
    badgeState = override;
    if (override === 'working') {
      if (config.showAgentFocus === true && !workspaceRedacted) {
        details = agentFocus || activeStepTitle || 'Updating Discord Rich Presence';
      } else {
        details = allowFileName
          ? 'Editing App.tsx'
          : workspaceRedacted
            ? 'Editing code'
            : 'Editing TypeScript';
      }
    } else if (override === 'blocked') {
      details = blockedDetailsText;
    } else if (override === 'waiting') {
      details = waitingDetailsText;
    } else if (override === 'idle') {
      details = idleDetailsText;
    } else if (override === 'original') {
      details = 'Using Google Antigravity';
    }
  } else {
    const hookEvent = String(safeState.hookEventName || '');
    const termReason = String(safeState.terminationReason || '');
    const hasHookError = Boolean(safeState.error) || termReason === 'ERROR';

    if (hasHookError) {
      badgeState = 'blocked';
      details = blockedDetailsText;
    } else if (toolInfo.waiting && ageMs < IDLE_THRESHOLD_MS * 5) {
      badgeState = 'waiting';
      details =
        customWaitingText ||
        (toolInfo.category === 'waiting_plan'
          ? 'Waiting for plan approval'
          : 'Waiting for input');
    } else if (hookEvent === 'Stop' && safeState.fullyIdle !== false) {
      if (signals.lastToolErrored && ageMs < 60_000) {
        badgeState = 'blocked';
        details = customBlockedText || 'Blocked · Check last error';
      } else if (isFreshCompaction) {
        badgeState = 'working';
        details = 'Compacting Context';
      } else {
        badgeState = 'idle';
        details = idleDetailsText;
      }
    } else if ((hookEvent === 'PreInvocation' || hookEvent === 'SessionStart') && ageMs < IDLE_THRESHOLD_MS) {
      badgeState = 'working';
      const liveFocusText = agentFocus || activeStepTitle;
      if (isFreshCompaction) {
        details = 'Compacting Context';
      } else if (config.showAgentFocus === true && liveFocusText) {
        details = liveFocusText;
      } else if (parallelSubagents.length >= 2) {
        const typeLabels = Array.from(
          new Set(
            parallelSubagents.map((s) =>
              s.typeName === 'browser'
                ? 'Browser'
                : s.typeName === 'research'
                  ? 'Research'
                  : s.typeName === 'image-generator'
                    ? 'Image'
                    : 'Subagent'
            )
          )
        );
        details =
          typeLabels.length === 2 && !typeLabels.includes('Subagent')
            ? `${typeLabels[0]} + ${typeLabels[1]} Agents`
            : `Running ${parallelSubagents.length} Parallel Subagents`;
      } else {
        switch (toolInfo.category) {
          case 'editing': {
            if (workspaceRedacted) {
              details = 'Editing code';
            } else if (sensitiveFile) {
              details = 'Editing config';
            } else if (allowFileName && displayFileName) {
              details = `Editing ${displayFileName}`;
            } else if (fileRole?.edit) {
              details = fileRole.edit;
            } else {
              details = detectedLanguage ? `Editing ${detectedLanguage}` : 'Editing code';
            }
            break;
          }
          case 'reading': {
            if (workspaceRedacted) {
              details = 'Exploring codebase';
            } else if (sensitiveFile) {
              details = 'Reading config';
            } else if (allowFileName && displayFileName) {
              details = `Reading ${displayFileName}`;
            } else if (fileRole?.read) {
              details = fileRole.read;
            } else {
              details = detectedLanguage ? `Reading ${detectedLanguage}` : 'Exploring codebase';
            }
            break;
          }
          case 'command':
            details = workspaceRedacted
              ? 'Running terminal command'
              : toolInfo.commandIntent || 'Running terminal command';
            break;
          case 'searching_code':
            details = 'Searching codebase';
            break;
          case 'searching_web':
            details = 'Searching the web';
            break;
          case 'browsing':
            details = 'Running Browser Agent';
            break;
          case 'subagent_research':
            details = 'Running Research Agent';
            break;
          case 'subagent_image':
            details = 'Generating image';
            break;
          case 'subagent':
            details =
              !workspaceRedacted && toolInfo.roleName
                ? `Subagent · ${truncateDiscord(toolInfo.roleName, 36)}`
                : 'Running Subagent';
            break;
          case 'swarm':
            details =
              swarmActiveWorkers > 0
                ? `Swarm · ${swarmActiveWorkers} ${swarmActiveWorkers === 1 ? 'worker' : 'workers'} active`
                : 'Coordinating Swarm';
            break;
          case 'workflow':
            details = 'Running Agent Workflow';
            break;
          case 'messaging_agent':
            details =
              swarmActiveWorkers > 0
                ? `Swarm · ${swarmActiveWorkers} ${swarmActiveWorkers === 1 ? 'worker' : 'workers'} active`
                : 'Messaging Subagent';
            break;
          case 'artifact':
            details = !workspaceRedacted && toolInfo.artifactLabel ? toolInfo.artifactLabel : 'Drafting Artifact';
            break;
          case 'skill':
            details = !workspaceRedacted && toolInfo.skillName
              ? `Using Skill · ${truncateDiscord(toolInfo.skillName, 36)}`
              : 'Reading Skill';
            break;
          case 'mcp':
            details = !workspaceRedacted && toolInfo.mcpLabel ? toolInfo.mcpLabel : 'Using MCP tool';
            break;
          default:
            details = thinkingDetailsText;
            break;
        }
      }
    } else if (ageMs < IDLE_THRESHOLD_MS && signals.lastToolCall) {
      badgeState = 'working';
      details = config.showAgentFocus === true && agentFocus ? agentFocus : thinkingDetailsText;
    } else {
      badgeState = 'idle';
      details = idleDetailsText;
    }
  }

  // Temporary Snooze, Quiet Hours, and 2-stage Idle -> Away -> Auto-Hide
  const snoozeUntilMs = Number(config.snoozeUntilMs || 0);
  const snoozedActive = Boolean(override === 'auto' && snoozeUntilMs > nowMs);
  const quietHoursActive = Boolean(override === 'auto' && isWithinQuietHours(config, nowMs));
  const awayMinutes = Number(config.awayMinutes || 5);
  const idleHideMinutes = Number(config.idleHideMinutes || 15);
  const idleSinceMs = lastUpdatedMs > 0 ? lastUpdatedMs : Number(appStartedAtMs || nowMs);
  const idleDurationMs = Math.max(0, nowMs - idleSinceMs);
  const isAway = Boolean(
    config.awayEnabled &&
      override === 'auto' &&
      badgeState === 'idle' &&
      awayMinutes >= 1 &&
      idleDurationMs >= awayMinutes * 60_000
  );
  if (isAway) {
    details = String(config.customAwayText || '').trim() || 'Away · Stepping out';
  }
  const idleHiddenActive = Boolean(
    config.idleHideEnabled &&
      override === 'auto' &&
      badgeState === 'idle' &&
      idleHideMinutes >= 1 &&
      idleDurationMs >= idleHideMinutes * 60_000
  );
  const hideReason = snoozedActive
    ? 'snoozed'
    : quietHoursActive
      ? 'quiet_hours'
      : idleHiddenActive
        ? 'idle_hidden'
        : '';
  const shouldHidePresence = Boolean(hideReason);

  // Build line 2 (`state`) from Workspace (+ Multi-Root + Alias + Git branch/op) + Tech Stack + AI Model + Session/Cache Stats
  const cacheLabel =
    formatCachePercent(cacheHitPercent) || (override !== 'auto' ? '96% cache' : '');
  const statsLabel =
    formatSessionStats({
      turnCount,
      contextTokens,
      cacheHitPercent,
      includeCache: config.showCacheStats === true,
    }) ||
    (override !== 'auto'
      ? config.showCacheStats === true
        ? 'Turn 12 · 64k ctx · 96% cache'
        : 'Turn 12 · 64k ctx'
      : '');
  const stateParts = [];
  if (config.showWorkspace !== false) {
    if (workspaceRedacted) {
      stateParts.push('Private workspace');
    } else if (displayWorkspaceName) {
      const branchSuffix = config.showGitBranch !== false && gitBranchDisplay ? ` (${gitBranchDisplay})` : '';
      stateParts.push(`Workspace: ${displayWorkspaceName}${multiRootSuffix}${branchSuffix}`);
    } else {
      stateParts.push('No active workspace');
    }
  }
  if (config.showTechStack !== false && detectedStack && !workspaceRedacted) {
    stateParts.push(detectedStack);
  }
  if (config.showModel !== false && modelLabel) {
    stateParts.push(stateParts.length > 0 ? modelLabel : `Model: ${modelLabel}`);
  }
  if (config.showSessionStats === true && statsLabel) {
    stateParts.push(statsLabel);
  } else if (config.showCacheStats === true && cacheLabel) {
    stateParts.push(cacheLabel);
  }
  let stateLine = stateParts.length > 0 ? stateParts.join(' · ') : 'Coding in Antigravity';

  // Apply optional custom details / state format templates (strictly privacy-aware)
  const templateVars = {
    action: details,
    state: stateLine,
    workspace:
      config.showWorkspace !== false
        ? workspaceRedacted
          ? 'Private workspace'
          : displayWorkspaceName
            ? `${displayWorkspaceName}${multiRootSuffix}`
            : ''
        : '',
    branch: config.showWorkspace !== false && config.showGitBranch !== false && !workspaceRedacted ? gitBranchDisplay : '',
    stack: config.showTechStack !== false && !workspaceRedacted ? detectedStack : '',
    model: config.showModel !== false ? modelLabel : '',
    effort: config.showModel !== false ? modelEffort : '',
    file: displayFileName,
    folder: activeFolder,
    lang: !workspaceRedacted ? detectedLanguage : '',
    turns: turnCount > 0 ? `Turn ${turnCount}` : '',
    ctx: contextTokens > 0 ? `${formatContextTokens(contextTokens)} ctx` : '',
    out: outputTokens > 0 ? `${formatContextTokens(outputTokens)} out` : '',
    cache: cacheLabel,
    skill: activeSkill,
    mode: activeMode,
    step: activeStepTitle,
    progress: stepProgressLabel,
    worktree: gitIsWorktree ? 'worktree' : '',
    surface,
    focus: !workspaceRedacted ? agentFocus || activeStepTitle : '',
  };
  if (config.customDetailsTemplate) {
    const rendered = renderStatusTemplate(config.customDetailsTemplate, templateVars);
    if (rendered) details = rendered;
  }
  if (config.customStateTemplate) {
    const rendered = renderStatusTemplate(config.customStateTemplate, templateVars);
    if (rendered) stateLine = rendered;
  }

  // Native Discord `party.size` progress indicator (update_steps checklist or active swarm workers)
  let party = null;
  if (config.showStepProgress !== false && !workspaceRedacted) {
    const hasLiveChecklist = Boolean(
      stepProgress &&
        stepProgress.total >= 2 &&
        stepProgress.current >= 1 &&
        (badgeState === 'working' || stepProgress.inProgress > 0)
    );
    if (hasLiveChecklist) {
      party = {
        id: `agy-steps-${String(safeState.conversationId || 'session').slice(0, 24)}`,
        size: [stepProgress.current, stepProgress.total],
      };
    } else if (badgeState === 'working' && swarmActiveWorkers >= 1 && swarmSpawnedTotal >= 2) {
      party = {
        id: `agy-swarm-${String(safeState.conversationId || 'session').slice(0, 24)}`,
        size: [Math.min(swarmActiveWorkers, swarmSpawnedTotal), swarmSpawnedTotal],
      };
    } else if (override === 'working') {
      party = { id: 'agy-steps-preview', size: [2, 4] };
    }
  }

  // Optional Discord Activity buttons (up to 2: auto "View Repo" + optional 2nd custom button)
  const buttons = [];
  if (config.showRepoButton === true) {
    const customUrl = sanitizeButtonUrl(config.customButtonUrl || '');
    const customLabelRaw = truncateDiscord(config.customButtonLabel || '', 32);
    const sameAsRepo = Boolean(
      detectedRepoUrl && customUrl && detectedRepoUrl.toLowerCase() === customUrl.toLowerCase()
    );

    if (detectedRepoUrl) {
      const repoBtnLabel = truncateDiscord(config.customRepoButtonLabel || '', 32) || 'View Repo';
      buttons.push({
        label: sameAsRepo && customLabelRaw ? customLabelRaw : repoBtnLabel,
        url: detectedRepoUrl,
      });
    }
    if (customUrl && !sameAsRepo) {
      const defaultLabel = customUrl.includes('github.com') ? 'View GitHub' : 'Open Link';
      buttons.push({
        label: customLabelRaw || defaultLabel,
        url: customUrl,
      });
    }
  }

  // Assets mapping (3 official logo variants + Auto theme x Composite vs Split + Plain Idle option)
  const keys = { ...DEFAULT_ASSET_KEYS, ...(config.assetKeys || {}) };
  const rawLogoVariant = VALID_LOGO_VARIANTS.has(config.logoVariant) ? config.logoVariant : 'color';
  const logoVariant =
    rawLogoVariant === 'auto'
      ? config.hostTheme === 'light'
        ? 'dark'
        : 'white'
      : rawLogoVariant;
  const assetBadgeState =
    config.plainLogoWhenIdle === true && badgeState === 'idle' && !isAway ? 'original' : badgeState;
  const stateLabels = {
    original: 'Google Antigravity',
    working: 'Working',
    blocked: 'Blocked',
    waiting: 'Waiting',
    idle: 'Idle',
  };
  const badgeLabel = isAway ? 'Away' : stateLabels[badgeState] || 'Idle';

  // Rich privacy-aware hover tooltips (`large_text` & `small_text`) + optional custom tooltip template
  const largeTooltipParts = ['Google Antigravity'];
  if (badgeState !== 'original') largeTooltipParts.push(badgeLabel);
  if (activeMode && !workspaceRedacted) {
    largeTooltipParts.push(activeMode);
  }
  if (activeSkill && !workspaceRedacted) {
    largeTooltipParts.push(`Skill: ${activeSkill}`);
  }
  if (config.showWorkspace !== false && visibleExtraWorkspaces.length > 0 && !workspaceRedacted) {
    largeTooltipParts.push([displayWorkspaceName, ...visibleExtraWorkspaces].join(', '));
  }
  if (config.showTechStack !== false && detectedStack && !workspaceRedacted) {
    largeTooltipParts.push(detectedStack);
  }
  if (config.showWorkspace !== false && config.showGitBranch !== false && gitBranchDisplay && !workspaceRedacted) {
    largeTooltipParts.push(gitIsWorktree ? `${gitBranchDisplay} (worktree)` : gitBranchDisplay);
  }
  if (config.showModel !== false && modelLabel) {
    largeTooltipParts.push(modelLabel);
  }
  if (config.showSessionStats === true && statsLabel) {
    largeTooltipParts.push(statsLabel);
  } else if (config.showCacheStats === true && cacheLabel) {
    largeTooltipParts.push(cacheLabel);
  }
  const customLargeTooltip = config.customLargeTextTemplate
    ? renderStatusTemplate(config.customLargeTextTemplate, templateVars)
    : '';
  const largeTooltip = truncateDiscord(customLargeTooltip || largeTooltipParts.join(' · '), 128);
  const customSmallTooltip = config.customSmallTextTemplate
    ? renderStatusTemplate(config.customSmallTextTemplate, templateVars)
    : '';
  const smallTooltip = truncateDiscord(
    customSmallTooltip || (badgeState === 'working' && details ? `${badgeLabel} · ${details}` : badgeLabel),
    128
  );

  // Clickable Discord card URLs (`state_url`, `details_url`, `large_url`, `small_url`)
  let stateUrl = '';
  let detailsUrl = '';
  let largeUrl = '';
  let smallUrl = '';
  if (config.clickableLinks === true && !workspaceRedacted && detectedRepoUrl && detectedRepoUrl.length <= 256) {
    stateUrl = detectedRepoUrl;
    largeUrl = detectedRepoUrl;
    smallUrl = detectedRepoUrl;
    const fileUrl =
      allowFileName && !sensitiveFile && toolInfo.filePath
        ? buildRepoFileUrl(detectedRepoUrl, gitBranch, workspaceDir, toolInfo.filePath)
        : '';
    detailsUrl = fileUrl || detectedRepoUrl;
  }

  // Custom external HTTPS large image URL (optional)
  const customLargeImage = sanitizeButtonUrl(config.customLargeImageUrl || '');
  const useCustomLargeImage = Boolean(customLargeImage && customLargeImage.length <= 256);

  const smallKeyMap = {
    working: keys.badgeWorking,
    blocked: keys.badgeBlocked,
    waiting: keys.badgeWaiting,
    idle: keys.badgeIdle,
  };
  const smallKey = smallKeyMap[assetBadgeState];

  let assets;
  if (useCustomLargeImage) {
    assets = {
      large_image: customLargeImage,
      large_text: largeTooltip,
      ...(largeUrl ? { large_url: largeUrl } : {}),
      ...(smallKey ? { small_image: smallKey, small_text: smallTooltip, ...(smallUrl ? { small_url: smallUrl } : {}) } : {}),
    };
  } else if (config.iconMode === 'split') {
    assets = {
      large_image: `agy_${logoVariant}_original`,
      large_text: largeTooltip,
      ...(largeUrl ? { large_url: largeUrl } : {}),
      ...(smallKey ? { small_image: smallKey, small_text: smallTooltip, ...(smallUrl ? { small_url: smallUrl } : {}) } : {}),
    };
  } else {
    assets = {
      large_image: `agy_${logoVariant}_${assetBadgeState}`,
      large_text: largeTooltip,
      ...(largeUrl ? { large_url: largeUrl } : {}),
    };
  }

  // Timer mode ('uptime' | 'session' | 'task' | 'hidden'), activityType, and statusDisplayType
  const timerMode = VALID_TIMER_MODES.has(config.timerMode) ? config.timerMode : 'uptime';
  const timerStartMs =
    timerMode === 'task'
      ? Number(safeState.taskStartedAtMs || signals.lastUserInputAtMs || safeState.sessionStartedAtMs || appStartedAtMs || nowMs)
      : timerMode === 'session'
        ? Number(safeState.sessionStartedAtMs || appStartedAtMs || nowMs)
        : Number(appStartedAtMs || nowMs);
  const rawActType = Number(config.activityType);
  const activityType = VALID_ACTIVITY_TYPES.has(rawActType) ? rawActType : 0;
  const rawDisplayType = Number(config.statusDisplayType);
  const statusDisplayType = VALID_STATUS_DISPLAY_TYPES.has(rawDisplayType) ? rawDisplayType : 0;

  const activity = {
    type: activityType,
    ...(statusDisplayType !== 0 ? { status_display_type: statusDisplayType } : {}),
    details: truncateDiscord(details, 128),
    ...(detailsUrl ? { details_url: detailsUrl } : {}),
    state: truncateDiscord(stateLine, 128),
    ...(stateUrl ? { state_url: stateUrl } : {}),
    ...(timerMode !== 'hidden'
      ? {
          timestamps: {
            start: Math.floor(timerStartMs / 1000),
          },
        }
      : {}),
    assets,
    ...(party ? { party } : {}),
    ...(buttons.length > 0 ? { buttons: buttons.slice(0, 2) } : {}),
  };

  return {
    logoVariant,
    assetBadgeState,
    activityType,
    statusDisplayType,
    badgeState,
    badgeLabel,
    isAway,
    snoozeUntilMs: snoozedActive ? snoozeUntilMs : 0,
    workspaceName,
    workspaceAlias,
    displayWorkspaceName,
    extraWorkspaces: visibleExtraWorkspaces,
    appliedWorkspacePreset,
    workspaceRedacted,
    gitBranch,
    gitOperation,
    gitIsWorktree,
    gitHasUnpushed,
    techStack: detectedStack,
    repoUrl: detectedRepoUrl,
    detectedLanguage,
    sensitiveFile,
    activeFolder,
    surface,
    agentFocus,
    activeSkill,
    activeMode,
    stepProgress,
    turnCount,
    contextTokens,
    outputTokens,
    cacheHitPercent,
    swarmActiveWorkers,
    swarmSpawnedTotal,
    parallelSubagentCount: parallelSubagents.length,
    shouldHidePresence,
    hideReason,
    timerMode,
    modelLabel,
    modelEffort,
    fileName: displayFileName,
    activity,
  };
}
