import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
import {
  DEFAULT_CLIENT_ID,
  getDataPaths,
  importConfig,
  loadConfigSync,
  readJsonSyncSafe,
  resetConfig,
  saveConfigPatch,
  writeJsonAtomic,
} from '../../shared/store.mjs';
import { resolveActivitySnapshot } from '../../scripts/state-parser.mjs';
import { checkForPluginUpdate } from '../../scripts/update-checker.mjs';

const PANEL_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(PANEL_DIR, '..', '..');
const PLUGIN_MANIFEST_PATH = path.join(PLUGIN_ROOT, 'plugin.json');
const DISCORD_ASSETS_DIR = path.join(PLUGIN_ROOT, 'assets', 'discord');
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };
const PANEL_STARTED_AT_MS = Date.now();

let cachedUpdateInfo = {
  enabled: true,
  configured: false,
  currentVersion: '1.0.0',
  latestVersion: '',
  updateAvailable: false,
  releaseUrl: '',
};
let updateCheckInFlight = false;

function triggerBackgroundUpdateCheck(config) {
  if (updateCheckInFlight) return;
  const manifest = readJsonSyncSafe(PLUGIN_MANIFEST_PATH, {}) || {};
  const { updateCachePath } = getDataPaths();
  if (!config.checkUpdates) {
    cachedUpdateInfo = {
      enabled: false,
      configured: Boolean(manifest.repository),
      currentVersion: String(manifest.version || '1.0.0'),
      latestVersion: '',
      updateAvailable: false,
      releaseUrl: '',
    };
    return;
  }
  updateCheckInFlight = true;
  void checkForPluginUpdate({
    currentVersion: manifest.version || '1.0.0',
    repoField: manifest.repository,
    cachePath: updateCachePath,
    enabled: config.checkUpdates,
  })
    .then((info) => {
      cachedUpdateInfo = info;
    })
    .catch(() => {})
    .finally(() => {
      updateCheckInFlight = false;
    });
}

const ALLOWED_ICON_FILES = new Set([
  'agy_color_original.svg',
  'agy_color_working.svg',
  'agy_color_blocked.svg',
  'agy_color_waiting.svg',
  'agy_color_idle.svg',
  'agy_white_original.svg',
  'agy_white_working.svg',
  'agy_white_blocked.svg',
  'agy_white_waiting.svg',
  'agy_white_idle.svg',
  'agy_dark_original.svg',
  'agy_dark_working.svg',
  'agy_dark_blocked.svg',
  'agy_dark_waiting.svg',
  'agy_dark_idle.svg',
  'badge_working.svg',
  'badge_blocked.svg',
  'badge_waiting.svg',
  'badge_idle.svg',
]);

async function readPanelFile(relPath) {
  return fs.readFile(path.join(PANEL_DIR, relPath), 'utf8');
}

function buildStatusPayload() {
  const { statePath, runtimePath, leasePath, dataDir } = getDataPaths();
  const manifest = readJsonSyncSafe(PLUGIN_MANIFEST_PATH, {}) || {};
  const config = loadConfigSync();
  const state = readJsonSyncSafe(statePath, {}) || {};
  const runtime = readJsonSyncSafe(runtimePath, null);
  const lease = readJsonSyncSafe(leasePath, null);
  const appStartedAtMs = Number(runtime?.appStartedAtMs || PANEL_STARTED_AT_MS);
  const preview = resolveActivitySnapshot({
    state,
    config,
    appStartedAtMs,
    nowMs: Date.now(),
  });

  const daemonFresh =
    Boolean(runtime?.daemonAlive) &&
    Number(runtime?.updatedAtMs || 0) > 0 &&
    Date.now() - Number(runtime.updatedAtMs) < 15_000;

  let statusCode = 'daemon_idle';
  if (!config.enabled) {
    statusCode = 'paused';
  } else if (!config.clientId) {
    statusCode = 'missing_client_id';
  } else if (daemonFresh) {
    statusCode = runtime.statusCode || 'waiting_discord';
  } else {
    statusCode = 'daemon_starting';
  }

  triggerBackgroundUpdateCheck(config);

  const leaseFresh = Boolean(
    lease?.pid &&
      Number(lease.updatedAtMs || 0) > 0 &&
      Date.now() - Number(lease.updatedAtMs) < 15_000
  );

  return {
    config,
    defaultClientId: DEFAULT_CLIENT_ID,
    pluginVersion: String(manifest.version || '1.0.0'),
    update: cachedUpdateInfo,
    runtime: {
      pid: daemonFresh ? Number(runtime?.pid || 0) : 0,
      connected: Boolean(daemonFresh && runtime?.connected),
      daemonAlive: daemonFresh,
      statusCode,
      lastError: daemonFresh ? String(runtime?.lastError || '') : '',
      discordUser: daemonFresh ? runtime?.discordUser || null : null,
      appStartedAtMs,
    },
    diagnostics: {
      version: String(manifest.version || '1.0.0'),
      nodeVersion: process.version,
      platform: process.platform,
      daemonPid: daemonFresh ? Number(runtime?.pid || 0) : 0,
      connectedPipe: daemonFresh ? String(runtime?.connectedPipe || '') : '',
      lastSyncedAtMs: daemonFresh ? Number(runtime?.lastSyncedAtMs || 0) : 0,
      syncIntervalSec: daemonFresh ? Number(runtime?.syncIntervalSec || config.syncIntervalSec || 3) : Number(config.syncIntervalSec || 3),
      syncHistory: daemonFresh && Array.isArray(runtime?.syncHistory) ? runtime.syncHistory.slice(0, 8) : [],
      leaseHolderPid: leaseFresh ? Number(lease?.pid || 0) : 0,
      leaseRole:
        !daemonFresh
          ? 'offline'
          : leaseFresh && Number(lease?.pid) === Number(runtime?.pid)
            ? 'primary'
            : runtime?.statusCode === 'standby'
              ? 'standby'
              : 'primary',
      statusCode,
      dataDir,
    },
    preview,
    paths: {
      assetsDir: DISCORD_ASSETS_DIR,
      dataDir,
    },
  };
}

const app = new SidecarApp();

app.page('/', async () => {
  const html = await readPanelFile('index.html');
  return new Response(html, {
    contentType: 'text/html; charset=utf-8',
    headers: NO_STORE_HEADERS,
  });
});

app.page('/styles.css', async () => {
  const css = await readPanelFile('styles.css');
  return new Response(css, {
    contentType: 'text/css; charset=utf-8',
    headers: NO_STORE_HEADERS,
  });
});

app.page('/app.js', async () => {
  const js = await readPanelFile('app.js');
  return new Response(js, {
    contentType: 'application/javascript; charset=utf-8',
    headers: NO_STORE_HEADERS,
  });
});

for (const iconFile of ALLOWED_ICON_FILES) {
  app.page(`/icons/${iconFile}`, async () => {
    const svg = await fs.readFile(path.join(DISCORD_ASSETS_DIR, iconFile), 'utf8');
    return new Response(svg, {
      contentType: 'image/svg+xml; charset=utf-8',
      headers: { 'Cache-Control': 'public, max-age=3600' },
    });
  });
}

app.api(
  '/api/status',
  async () =>
    new Response(JSON.stringify(buildStatusPayload()), {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: NO_STORE_HEADERS,
    }),
  'GET'
);

app.api(
  '/api/config',
  async (data) => {
    let patch = data;
    if (typeof data === 'string') {
      try {
        patch = JSON.parse(data);
      } catch {
        patch = {};
      }
    }
    await saveConfigPatch(patch && typeof patch === 'object' ? patch : {});
    return new Response(JSON.stringify({ ok: true, ...buildStatusPayload() }), {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: NO_STORE_HEADERS,
    });
  },
  'POST'
);

app.api(
  '/api/reconnect',
  async () => {
    const { controlPath } = getDataPaths();
    await writeJsonAtomic(controlPath, { reconnectRequestedAtMs: Date.now() });
    return new Response(JSON.stringify({ ok: true, ...buildStatusPayload() }), {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: NO_STORE_HEADERS,
    });
  },
  'POST'
);

app.api(
  '/api/import',
  async (data) => {
    let parsed = data;
    if (typeof data === 'string') {
      try {
        parsed = JSON.parse(data);
      } catch {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), {
          status: 400,
          contentType: 'application/json; charset=utf-8',
          headers: NO_STORE_HEADERS,
        });
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return new Response(JSON.stringify({ ok: false, error: 'Config must be a JSON object' }), {
        status: 400,
        contentType: 'application/json; charset=utf-8',
        headers: NO_STORE_HEADERS,
      });
    }
    await importConfig(parsed);
    return new Response(JSON.stringify({ ok: true, ...buildStatusPayload() }), {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: NO_STORE_HEADERS,
    });
  },
  'POST'
);

app.api(
  '/api/reset',
  async () => {
    await resetConfig();
    return new Response(JSON.stringify({ ok: true, ...buildStatusPayload() }), {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: NO_STORE_HEADERS,
    });
  },
  'POST'
);

app.run();
