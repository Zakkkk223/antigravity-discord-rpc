import { promises as fs } from 'node:fs';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CLIENT_ID = '1579214923920052334';
export const VALID_LOGO_VARIANTS = new Set(['color', 'white', 'dark', 'auto']);
export const VALID_TIMER_MODES = new Set(['uptime', 'session', 'task', 'hidden']);
export const VALID_ACTIVITY_TYPES = new Set([0, 2, 3, 5]); // 0=Playing, 2=Listening, 3=Watching, 5=Competing
export const VALID_STATUS_DISPLAY_TYPES = new Set([0, 1, 2]); // 0=Name, 1=State, 2=Details
export const VALID_FILTER_MODES = new Set(['blacklist', 'allowlist']);
export const VALID_PIPE_SLOTS = new Set(['auto', 0, 1, 2, 3]);
export const VALID_SYNC_INTERVALS = new Set([3, 5, 10]);
export const VALID_HOST_THEMES = new Set(['dark', 'light']);
export const VALID_PRESET_NAMES = new Set(['full', 'balanced', 'stealth']);

export const PRESET_OVERRIDES = Object.freeze({
  full: Object.freeze({
    showWorkspace: true,
    showGitBranch: true,
    showTechStack: true,
    showFileName: true,
    showModel: true,
    showAgentFocus: true,
    showStepProgress: true,
    showSessionStats: true,
    showRepoButton: true,
    clickableLinks: true,
    timerMode: 'uptime',
  }),
  balanced: Object.freeze({
    showWorkspace: true,
    showGitBranch: true,
    showTechStack: true,
    showFileName: true,
    showModel: true,
    showAgentFocus: false,
    showStepProgress: true,
    showSessionStats: false,
    showRepoButton: false,
    clickableLinks: false,
    timerMode: 'uptime',
  }),
  stealth: Object.freeze({
    showWorkspace: false,
    showGitBranch: false,
    showTechStack: false,
    showFileName: false,
    showModel: true,
    showAgentFocus: false,
    showStepProgress: false,
    showSessionStats: false,
    showRepoButton: false,
    clickableLinks: false,
    timerMode: 'hidden',
  }),
});

export const DEFAULT_ASSET_KEYS = Object.freeze({
  badgeWorking: 'badge_working',
  badgeBlocked: 'badge_blocked',
  badgeWaiting: 'badge_waiting',
  badgeIdle: 'badge_idle',
});

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  clientId: DEFAULT_CLIENT_ID,
  activityType: 0, // 0=Playing, 3=Watching, 5=Competing
  statusDisplayType: 0, // 0=App Name, 1=State, 2=Details
  showWorkspace: true,
  showGitBranch: true,
  showTechStack: true,
  showFileName: true,
  showModel: true,
  showEffortTier: false,
  showAgentFocus: false,
  showStepProgress: true,
  showSessionStats: false,
  showCacheStats: false,
  showRepoButton: false,
  clickableLinks: false,
  customButtonUrl: '',
  customButtonLabel: '',
  customRepoButtonLabel: '',
  customLargeImageUrl: '',
  customIdleText: '',
  customAwayText: '',
  customBlockedText: '',
  customWaitingText: '',
  customWorkingText: '',
  customDetailsTemplate: '',
  customStateTemplate: '',
  customLargeTextTemplate: '',
  customSmallTextTemplate: '',
  plainLogoWhenIdle: false,
  checkUpdates: true,
  timerMode: 'uptime', // 'uptime' | 'session' | 'hidden'
  snoozeUntilMs: 0,
  awayEnabled: false,
  awayMinutes: 5,
  idleHideEnabled: false,
  idleHideMinutes: 15,
  quietHoursEnabled: false,
  quietHoursStart: '09:00',
  quietHoursEnd: '17:00',
  workspaceBlacklistEnabled: false,
  workspaceFilterMode: 'blacklist', // 'blacklist' | 'allowlist'
  workspaceBlacklist: [],
  workspaceAliases: {},
  workspacePresets: {},
  discordPipeSlot: 'auto', // 'auto' | 0 | 1 | 2 | 3
  syncIntervalSec: 3, // 3 | 5 | 10
  hostTheme: 'dark', // 'dark' | 'light'
  logoVariant: 'color', // 'color' | 'white' | 'dark' | 'auto'
  iconMode: 'composite', // 'composite' | 'split'
  previewStateOverride: 'auto', // 'auto' | 'original' | 'working' | 'blocked' | 'waiting' | 'idle'
  assetKeys: DEFAULT_ASSET_KEYS,
});

const VALID_ICON_MODES = new Set(['composite', 'split']);
const VALID_PREVIEW_STATES = new Set(['auto', 'original', 'working', 'blocked', 'waiting', 'idle']);

export function resolveDataDir(env = process.env) {
  const override = String(env?.DISCORD_RPC_DATA_DIR || '').trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'discord-rpc');
}

export function getDataPaths(env = process.env) {
  const dataDir = resolveDataDir(env);
  return {
    dataDir,
    configPath: path.join(dataDir, 'config.json'),
    statePath: path.join(dataDir, 'state.json'),
    runtimePath: path.join(dataDir, 'runtime-status.json'),
    leasePath: path.join(dataDir, 'daemon-lease.json'),
    updateCachePath: path.join(dataDir, 'update-cache.json'),
    controlPath: path.join(dataDir, 'control.json'),
  };
}

export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawClientId = typeof src.clientId === 'string' ? src.clientId.trim() : '';
  const strippedId = rawClientId.replace(/\s+/g, '');
  const cleanClientId = strippedId || DEFAULT_CLIENT_ID;
  const logoVariant = VALID_LOGO_VARIANTS.has(src.logoVariant)
    ? src.logoVariant
    : DEFAULT_CONFIG.logoVariant;
  const timerMode = VALID_TIMER_MODES.has(src.timerMode)
    ? src.timerMode
    : DEFAULT_CONFIG.timerMode;
  const rawIdleMin = Number(src.idleHideMinutes);
  const idleHideMinutes =
    Number.isFinite(rawIdleMin) && rawIdleMin >= 1 && rawIdleMin <= 480
      ? Math.round(rawIdleMin)
      : DEFAULT_CONFIG.idleHideMinutes;
  const workspaceBlacklist = Array.isArray(src.workspaceBlacklist)
    ? Array.from(
        new Set(
          src.workspaceBlacklist
            .map((v) => String(v || '').trim())
            .filter(Boolean)
            .slice(0, 50)
        )
      )
    : [];
  const iconMode = VALID_ICON_MODES.has(src.iconMode) ? src.iconMode : DEFAULT_CONFIG.iconMode;
  const previewStateOverride = VALID_PREVIEW_STATES.has(src.previewStateOverride)
    ? src.previewStateOverride
    : DEFAULT_CONFIG.previewStateOverride;

  const rawAssets = src.assetKeys && typeof src.assetKeys === 'object' ? src.assetKeys : {};
  const assetKeys = {};
  for (const [k, fallback] of Object.entries(DEFAULT_ASSET_KEYS)) {
    const val = typeof rawAssets[k] === 'string' ? rawAssets[k].trim() : '';
    assetKeys[k] = val || fallback;
  }

  const rawActivityType = Number(src.activityType);
  const activityType = VALID_ACTIVITY_TYPES.has(rawActivityType)
    ? rawActivityType
    : DEFAULT_CONFIG.activityType;
  const rawStatusDisplayType = Number(src.statusDisplayType);
  const statusDisplayType = VALID_STATUS_DISPLAY_TYPES.has(rawStatusDisplayType)
    ? rawStatusDisplayType
    : DEFAULT_CONFIG.statusDisplayType;
  const workspaceFilterMode = VALID_FILTER_MODES.has(src.workspaceFilterMode)
    ? src.workspaceFilterMode
    : DEFAULT_CONFIG.workspaceFilterMode;
  const rawPipe = src.discordPipeSlot === 'auto' || src.discordPipeSlot === '' || src.discordPipeSlot === undefined
    ? 'auto'
    : Number(src.discordPipeSlot);
  const discordPipeSlot = VALID_PIPE_SLOTS.has(rawPipe) ? rawPipe : DEFAULT_CONFIG.discordPipeSlot;
  const rawSyncSec = Number(src.syncIntervalSec);
  const syncIntervalSec = VALID_SYNC_INTERVALS.has(rawSyncSec)
    ? rawSyncSec
    : DEFAULT_CONFIG.syncIntervalSec;
  const hostTheme = VALID_HOST_THEMES.has(src.hostTheme) ? src.hostTheme : DEFAULT_CONFIG.hostTheme;
  const rawSnooze = Number(src.snoozeUntilMs || 0);
  const snoozeUntilMs = Number.isFinite(rawSnooze) && rawSnooze > 0 ? Math.round(rawSnooze) : 0;
  const rawAwayMin = Number(src.awayMinutes);
  const awayMinutes =
    Number.isFinite(rawAwayMin) && rawAwayMin >= 1 && rawAwayMin <= 120
      ? Math.round(rawAwayMin)
      : DEFAULT_CONFIG.awayMinutes;
  const workspaceAliases = {};
  if (src.workspaceAliases && typeof src.workspaceAliases === 'object' && !Array.isArray(src.workspaceAliases)) {
    for (const [k, v] of Object.entries(src.workspaceAliases).slice(0, 50)) {
      const key = String(k || '').trim().slice(0, 64);
      const val = String(v || '').trim().slice(0, 64);
      if (key && val) workspaceAliases[key] = val;
    }
  }
  const workspacePresets = {};
  if (src.workspacePresets && typeof src.workspacePresets === 'object' && !Array.isArray(src.workspacePresets)) {
    for (const [k, v] of Object.entries(src.workspacePresets).slice(0, 50)) {
      const key = String(k || '').trim().slice(0, 64);
      const val = String(v || '').trim().toLowerCase();
      if (key && VALID_PRESET_NAMES.has(val)) workspacePresets[key] = val;
    }
  }
  const normalizeHHMM = (val, fallback) => {
    const s = String(val || '').trim();
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : fallback;
  };
  const quietHoursStart = normalizeHHMM(src.quietHoursStart, DEFAULT_CONFIG.quietHoursStart);
  const quietHoursEnd = normalizeHHMM(src.quietHoursEnd, DEFAULT_CONFIG.quietHoursEnd);

  const customButtonUrl = typeof src.customButtonUrl === 'string' ? src.customButtonUrl.trim().slice(0, 512) : '';
  const customButtonLabel = typeof src.customButtonLabel === 'string' ? src.customButtonLabel.trim().slice(0, 32) : '';
  const customRepoButtonLabel =
    typeof src.customRepoButtonLabel === 'string' ? src.customRepoButtonLabel.trim().slice(0, 32) : '';
  const customLargeImageUrl =
    typeof src.customLargeImageUrl === 'string' ? src.customLargeImageUrl.trim().slice(0, 256) : '';
  const customIdleText = typeof src.customIdleText === 'string' ? src.customIdleText.trim().slice(0, 128) : '';
  const customAwayText = typeof src.customAwayText === 'string' ? src.customAwayText.trim().slice(0, 128) : '';
  const customBlockedText =
    typeof src.customBlockedText === 'string' ? src.customBlockedText.trim().slice(0, 128) : '';
  const customWaitingText =
    typeof src.customWaitingText === 'string' ? src.customWaitingText.trim().slice(0, 128) : '';
  const customWorkingText =
    typeof src.customWorkingText === 'string' ? src.customWorkingText.trim().slice(0, 128) : '';
  const customDetailsTemplate =
    typeof src.customDetailsTemplate === 'string' ? src.customDetailsTemplate.trim().slice(0, 160) : '';
  const customStateTemplate =
    typeof src.customStateTemplate === 'string' ? src.customStateTemplate.trim().slice(0, 160) : '';
  const customLargeTextTemplate =
    typeof src.customLargeTextTemplate === 'string' ? src.customLargeTextTemplate.trim().slice(0, 160) : '';
  const customSmallTextTemplate =
    typeof src.customSmallTextTemplate === 'string' ? src.customSmallTextTemplate.trim().slice(0, 160) : '';

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_CONFIG.enabled,
    clientId: cleanClientId,
    activityType,
    statusDisplayType,
    showWorkspace: typeof src.showWorkspace === 'boolean' ? src.showWorkspace : DEFAULT_CONFIG.showWorkspace,
    showGitBranch: typeof src.showGitBranch === 'boolean' ? src.showGitBranch : DEFAULT_CONFIG.showGitBranch,
    showTechStack: typeof src.showTechStack === 'boolean' ? src.showTechStack : DEFAULT_CONFIG.showTechStack,
    showFileName: typeof src.showFileName === 'boolean' ? src.showFileName : DEFAULT_CONFIG.showFileName,
    showModel: typeof src.showModel === 'boolean' ? src.showModel : DEFAULT_CONFIG.showModel,
    showEffortTier:
      typeof src.showEffortTier === 'boolean' ? src.showEffortTier : DEFAULT_CONFIG.showEffortTier,
    showAgentFocus:
      typeof src.showAgentFocus === 'boolean' ? src.showAgentFocus : DEFAULT_CONFIG.showAgentFocus,
    showStepProgress:
      typeof src.showStepProgress === 'boolean' ? src.showStepProgress : DEFAULT_CONFIG.showStepProgress,
    showSessionStats:
      typeof src.showSessionStats === 'boolean' ? src.showSessionStats : DEFAULT_CONFIG.showSessionStats,
    showCacheStats:
      typeof src.showCacheStats === 'boolean' ? src.showCacheStats : DEFAULT_CONFIG.showCacheStats,
    showRepoButton:
      typeof src.showRepoButton === 'boolean' ? src.showRepoButton : DEFAULT_CONFIG.showRepoButton,
    clickableLinks:
      typeof src.clickableLinks === 'boolean' ? src.clickableLinks : DEFAULT_CONFIG.clickableLinks,
    customButtonUrl,
    customButtonLabel,
    customRepoButtonLabel,
    customLargeImageUrl,
    customIdleText,
    customAwayText,
    customBlockedText,
    customWaitingText,
    customWorkingText,
    customDetailsTemplate,
    customStateTemplate,
    customLargeTextTemplate,
    customSmallTextTemplate,
    plainLogoWhenIdle:
      typeof src.plainLogoWhenIdle === 'boolean' ? src.plainLogoWhenIdle : DEFAULT_CONFIG.plainLogoWhenIdle,
    checkUpdates: typeof src.checkUpdates === 'boolean' ? src.checkUpdates : DEFAULT_CONFIG.checkUpdates,
    timerMode,
    snoozeUntilMs,
    awayEnabled: typeof src.awayEnabled === 'boolean' ? src.awayEnabled : DEFAULT_CONFIG.awayEnabled,
    awayMinutes,
    idleHideEnabled: typeof src.idleHideEnabled === 'boolean' ? src.idleHideEnabled : DEFAULT_CONFIG.idleHideEnabled,
    idleHideMinutes,
    quietHoursEnabled:
      typeof src.quietHoursEnabled === 'boolean' ? src.quietHoursEnabled : DEFAULT_CONFIG.quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    workspaceBlacklistEnabled:
      typeof src.workspaceBlacklistEnabled === 'boolean'
        ? src.workspaceBlacklistEnabled
        : DEFAULT_CONFIG.workspaceBlacklistEnabled,
    workspaceFilterMode,
    workspaceBlacklist,
    workspaceAliases,
    workspacePresets,
    discordPipeSlot,
    syncIntervalSec,
    hostTheme,
    logoVariant,
    iconMode,
    previewStateOverride,
    assetKeys,
  };
}

export function readJsonSyncSafe(filePath, fallback = null) {
  try {
    if (!filePath || !existsSync(filePath)) return fallback;
    const raw = readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJsonAtomicSync(filePath, data) {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const text = JSON.stringify(data, null, 2) + '\n';
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmpPath, text, 'utf8');
    renameSync(tmpPath, filePath);
  } catch {
    try {
      writeFileSync(filePath, text, 'utf8');
    } catch {
      // Ignore transient write contention
    }
  }
}

export async function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const text = JSON.stringify(data, null, 2) + '\n';
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tmpPath, text, 'utf8');
    await fs.rename(tmpPath, filePath);
  } catch {
    await fs.unlink(tmpPath).catch(() => {});
    await fs.writeFile(filePath, text, 'utf8');
  }
}

export function loadConfigSync(env = process.env) {
  const { configPath } = getDataPaths(env);
  const raw = readJsonSyncSafe(configPath, null);
  const normalized = normalizeConfig(raw);
  if (!raw) {
    try {
      writeJsonAtomicSync(configPath, normalized);
    } catch {
      // Non-fatal if read-only
    }
  }
  return normalized;
}

export async function saveConfigPatch(patch, env = process.env) {
  const { configPath } = getDataPaths(env);
  const current = loadConfigSync(env);
  const next = normalizeConfig({
    ...current,
    ...(patch && typeof patch === 'object' ? patch : {}),
    assetKeys: {
      ...current.assetKeys,
      ...(patch?.assetKeys && typeof patch.assetKeys === 'object' ? patch.assetKeys : {}),
    },
  });
  await writeJsonAtomic(configPath, next);
  return next;
}

export async function importConfig(rawConfig, env = process.env) {
  const { configPath } = getDataPaths(env);
  const next = normalizeConfig(rawConfig);
  await writeJsonAtomic(configPath, next);
  return next;
}

export async function resetConfig(env = process.env) {
  const { configPath } = getDataPaths(env);
  const next = normalizeConfig(DEFAULT_CONFIG);
  await writeJsonAtomic(configPath, next);
  return next;
}
