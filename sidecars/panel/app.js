(() => {
  const fetchFn =
    typeof window !== 'undefined' && window.sidecar?.fetch
      ? window.sidecar.fetch.bind(window.sidecar)
      : window.fetch.bind(window);

  const el = {
    brandIcon: document.getElementById('brand-icon'),
    updateBadge: document.getElementById('update-badge'),
    statusPill: document.getElementById('status-pill'),
    statusText: document.getElementById('status-text'),
    previewBadgeTag: document.getElementById('preview-badge-tag'),
    previewActivityHeader: document.getElementById('preview-activity-header'),
    previewLargeImg: document.getElementById('preview-large-img'),
    previewSmallImg: document.getElementById('preview-small-img'),
    previewDetails: document.getElementById('preview-details'),
    previewState: document.getElementById('preview-state'),
    previewElapsed: document.getElementById('preview-elapsed'),
    previewButtons: document.getElementById('preview-buttons'),
    previewMemberList: document.getElementById('preview-member-list'),
    saveToast: document.getElementById('save-toast'),
    optEnabled: document.getElementById('opt-enabled'),
    optWorkspace: document.getElementById('opt-workspace'),
    optGitBranch: document.getElementById('opt-git-branch'),
    optTechStack: document.getElementById('opt-tech-stack'),
    optFilename: document.getElementById('opt-filename'),
    optModel: document.getElementById('opt-model'),
    optEffortTier: document.getElementById('opt-effort-tier'),
    optAgentFocus: document.getElementById('opt-agent-focus'),
    optStepProgress: document.getElementById('opt-step-progress'),
    optSessionStats: document.getElementById('opt-session-stats'),
    optCacheStats: document.getElementById('opt-cache-stats'),
    optRepoButton: document.getElementById('opt-repo-button'),
    optClickableLinks: document.getElementById('opt-clickable-links'),
    optPlainIdle: document.getElementById('opt-plain-idle'),
    autoLogoImg: document.getElementById('auto-logo-img'),
    repoButtonPanel: document.getElementById('repo-button-panel'),
    repoDetectedHint: document.getElementById('repo-detected-hint'),
    inputRepoBtnLabel: document.getElementById('input-repo-btn-label'),
    inputCustomBtnLabel: document.getElementById('input-custom-btn-label'),
    inputCustomBtnUrl: document.getElementById('input-custom-btn-url'),
    btnSaveCustomUrl: document.getElementById('btn-save-custom-url'),
    formatStatusTag: document.getElementById('format-status-tag'),
    inputCustomIdle: document.getElementById('input-custom-idle'),
    inputCustomAway: document.getElementById('input-custom-away'),
    inputCustomBlocked: document.getElementById('input-custom-blocked'),
    inputCustomWaiting: document.getElementById('input-custom-waiting'),
    inputCustomWorking: document.getElementById('input-custom-working'),
    inputCustomLargeImg: document.getElementById('input-custom-large-img'),
    inputTplDetails: document.getElementById('input-tpl-details'),
    inputTplState: document.getElementById('input-tpl-state'),
    inputTplLargeText: document.getElementById('input-tpl-large-text'),
    inputTplSmallText: document.getElementById('input-tpl-small-text'),
    btnSaveFormat: document.getElementById('btn-save-format'),
    btnClearFormat: document.getElementById('btn-clear-format'),
    optUpdates: document.getElementById('opt-updates'),
    snoozeDesc: document.getElementById('snooze-desc'),
    btnSnoozeResume: document.getElementById('btn-snooze-resume'),
    optAway: document.getElementById('opt-away'),
    awayMinutesPanel: document.getElementById('away-minutes-panel'),
    optIdleHide: document.getElementById('opt-idle-hide'),
    idleMinutesPanel: document.getElementById('idle-minutes-panel'),
    optQuietHours: document.getElementById('opt-quiet-hours'),
    quietHoursPanel: document.getElementById('quiet-hours-panel'),
    inputQuietStart: document.getElementById('input-quiet-start'),
    inputQuietEnd: document.getElementById('input-quiet-end'),
    optBlacklist: document.getElementById('opt-blacklist'),
    filterDescText: document.getElementById('filter-desc-text'),
    blacklistPanel: document.getElementById('blacklist-panel'),
    inputBlacklist: document.getElementById('input-blacklist'),
    btnAddBlacklist: document.getElementById('btn-add-blacklist'),
    btnHideCurrentWs: document.getElementById('btn-hide-current-ws'),
    blacklistChips: document.getElementById('blacklist-chips'),
    aliasCountTag: document.getElementById('alias-count-tag'),
    inputAliasFolder: document.getElementById('input-alias-folder'),
    inputAliasName: document.getElementById('input-alias-name'),
    btnAddAlias: document.getElementById('btn-add-alias'),
    aliasChips: document.getElementById('alias-chips'),
    activeWsPresetTag: document.getElementById('active-ws-preset-tag'),
    wsPresetCountTag: document.getElementById('ws-preset-count-tag'),
    inputWsPresetFolder: document.getElementById('input-ws-preset-folder'),
    selectWsPresetMode: document.getElementById('select-ws-preset-mode'),
    btnAddWsPreset: document.getElementById('btn-add-ws-preset'),
    wsPresetChips: document.getElementById('ws-preset-chips'),
    diagVersionTag: document.getElementById('diag-version-tag'),
    diagDaemon: document.getElementById('diag-daemon'),
    diagStatus: document.getElementById('diag-status'),
    diagPipe: document.getElementById('diag-pipe'),
    diagLastSync: document.getElementById('diag-last-sync'),
    diagDataDir: document.getElementById('diag-data-dir'),
    diagRawPayload: document.getElementById('diag-raw-payload'),
    diagLogCount: document.getElementById('diag-log-count'),
    diagSyncLog: document.getElementById('diag-sync-log'),
    btnReconnect: document.getElementById('btn-reconnect'),
    btnCopyDebug: document.getElementById('btn-copy-debug'),
    btnResetDefaults: document.getElementById('btn-reset-defaults'),
    btnExportConfig: document.getElementById('btn-export-config'),
    btnImportConfig: document.getElementById('btn-import-config'),
    inputImportFile: document.getElementById('input-import-file'),
    errorBanner: document.getElementById('error-banner'),
    stateChips: Array.from(document.querySelectorAll('.state-chip[data-state]')),
    tplPresetBtns: Array.from(document.querySelectorAll('.state-chip[data-tpl-preset]')),
    snoozeMinBtns: Array.from(document.querySelectorAll('.state-chip[data-snooze-min]')),
    awayMinBtns: Array.from(document.querySelectorAll('.state-chip[data-away-min]')),
    idleMinBtns: Array.from(document.querySelectorAll('.state-chip[data-idle-min]')),
    logoCards: Array.from(document.querySelectorAll('.logo-card')),
    activityTypeBtns: Array.from(document.querySelectorAll('.seg-btn[data-activity-type]')),
    statusDisplayBtns: Array.from(document.querySelectorAll('.seg-btn[data-status-display]')),
    iconModeBtns: Array.from(document.querySelectorAll('.seg-btn[data-icon-mode]')),
    timerModeBtns: Array.from(document.querySelectorAll('.seg-btn[data-timer-mode]')),
    filterModeBtns: Array.from(document.querySelectorAll('.seg-btn[data-filter-mode]')),
    pipeSlotBtns: Array.from(document.querySelectorAll('.seg-btn[data-pipe-slot]')),
    syncSecBtns: Array.from(document.querySelectorAll('.seg-btn[data-sync-sec]')),
    presetBtns: Array.from(document.querySelectorAll('.seg-btn[data-preset]')),
    varChips: Array.from(document.querySelectorAll('.var-chip[data-tpl-var]')),
    tabBtns: Array.from(document.querySelectorAll('.tab-btn[data-tab]')),
    tabPanels: Array.from(document.querySelectorAll('.tab-panel[data-tab-panel]')),
  };

  const TEMPLATE_GALLERY = {
    minimal: {
      customDetailsTemplate: '{action}',
      customStateTemplate: '{lang} · {model}',
    },
    gitdev: {
      customDetailsTemplate: '{action}',
      customStateTemplate: '{workspace} ({branch}) · {stack}',
    },
    agentic: {
      customDetailsTemplate: '{mode} · {action}',
      customStateTemplate: '{model} ({effort}) · {turns} · {ctx} · {cache}',
    },
    zen: {
      customDetailsTemplate: 'Coding in Antigravity',
      customStateTemplate: '{stack} · {model}',
    },
  };

  function detectHostTheme() {
    try {
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
      const rgbMatch = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (rgbMatch) {
        const lum = 0.299 * Number(rgbMatch[1]) + 0.587 * Number(rgbMatch[2]) + 0.114 * Number(rgbMatch[3]);
        return lum > 140 ? 'light' : 'dark';
      }
      const hexMatch = bg.match(/^#([0-9a-f]{6})$/i);
      if (hexMatch) {
        const hex = hexMatch[1];
        const r = Number.parseInt(hex.slice(0, 2), 16);
        const g = Number.parseInt(hex.slice(2, 4), 16);
        const b = Number.parseInt(hex.slice(4, 6), 16);
        return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? 'light' : 'dark';
      }
      if (window.matchMedia?.('(prefers-color-scheme: light)').matches) return 'light';
    } catch {}
    return 'dark';
  }

  function formatAgo(tsMs) {
    if (!tsMs || tsMs <= 0) return 'Not synced yet';
    const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
    if (diffSec < 60) return `Synced ${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `Synced ${mins}m ago`;
    return `Synced ${Math.floor(mins / 60)}h ago`;
  }

  function formatSnoozeRemaining(untilMs) {
    const remMs = Math.max(0, Number(untilMs || 0) - Date.now());
    if (remMs <= 0) return '';
    const mins = Math.ceil(remMs / 60_000);
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${m}m` : `${h}h`;
    }
    return `${mins}m`;
  }

  function setActiveTab(tabName) {
    const valid = el.tabPanels.some((p) => p.dataset.tabPanel === tabName);
    const nextTab = valid ? tabName : 'display';
    el.tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === nextTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    el.tabPanels.forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.tabPanel !== nextTab);
    });
    try {
      sessionStorage.setItem('agy-discord-rpc-tab', nextTab);
    } catch {}
  }

  el.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveTab(btn.dataset.tab || 'display');
    });
  });

  try {
    const savedTab = sessionStorage.getItem('agy-discord-rpc-tab');
    if (savedTab) setActiveTab(savedTab);
  } catch {}

  const PRESETS = {
    full: {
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
    },
    balanced: {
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
    },
    stealth: {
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
    },
  };

  const ACTIVITY_HEADER_MAP = {
    0: 'PLAYING A GAME',
    2: 'LISTENING TO',
    3: 'WATCHING',
    5: 'COMPETING IN',
  };

  const ACTIVITY_VERB_MAP = {
    0: 'Playing',
    2: 'Listening to',
    3: 'Watching',
    5: 'Competing in',
  };

  let lastFocusedTplInput = el.inputTplState;

  function detectActivePreset(cfg) {
    for (const [name, p] of Object.entries(PRESETS)) {
      const matches = Object.entries(p).every(([k, v]) => cfg[k] === v);
      if (matches) return name;
    }
    return '';
  }

  let currentPayload = null;
  let toastTimer = null;

  function showToast(msg) {
    el.saveToast.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.saveToast.textContent = '';
    }, 1800);
  }

  function formatElapsed(startSec) {
    if (!startSec) return '00:00 elapsed';
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - startSec);
    const hrs = Math.floor(diff / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    const secs = diff % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hrs > 0
      ? `${pad(hrs)}:${pad(mins)}:${pad(secs)} elapsed`
      : `${pad(mins)}:${pad(secs)} elapsed`;
  }

  function renderStatusPill(runtime) {
    const code = runtime?.statusCode || 'missing_client_id';
    el.statusPill.className = 'status-pill';
    if (code === 'connected') {
      el.statusPill.classList.add('is-ok');
      const user = runtime.discordUser?.globalName || runtime.discordUser?.username;
      el.statusText.textContent = user ? `Connected · ${user}` : 'Connected';
    } else if (code === 'snoozed') {
      el.statusPill.classList.add('is-paused');
      const left = formatSnoozeRemaining(currentPayload?.config?.snoozeUntilMs);
      el.statusText.textContent = left ? `Snoozed · ${left}` : 'Snoozed';
    } else if (code === 'quiet_hours') {
      el.statusPill.classList.add('is-paused');
      el.statusText.textContent = 'Quiet Hours';
    } else if (code === 'idle_hidden') {
      el.statusPill.classList.add('is-paused');
      el.statusText.textContent = 'Hidden · Idle';
    } else if (code === 'standby') {
      el.statusPill.classList.add('is-paused');
      el.statusText.textContent = 'Standby';
    } else if (code === 'paused') {
      el.statusPill.classList.add('is-paused');
      el.statusText.textContent = 'Paused';
    } else if (code === 'missing_client_id') {
      el.statusPill.classList.add('is-warn');
      el.statusText.textContent = 'Set Client ID';
    } else if (code === 'waiting_discord' || code === 'daemon_starting') {
      el.statusPill.classList.add('is-warn');
      el.statusText.textContent = 'Waiting for Discord';
    } else {
      el.statusPill.classList.add('is-err');
      el.statusText.textContent = 'Disconnected';
    }
  }

  function renderPreview(payload) {
    const cfg = payload.config || {};
    const preview = payload.preview || {};
    const activity = preview.activity || {};
    const badgeState = preview.badgeState || 'idle';
    const assetBadgeState = preview.assetBadgeState || badgeState;
    const variant = preview.logoVariant || (cfg.logoVariant === 'auto' ? (detectHostTheme() === 'light' ? 'dark' : 'white') : cfg.logoVariant || 'color');

    if (el.brandIcon) {
      el.brandIcon.src = `/icons/agy_${variant}_original.svg`;
    }
    if (el.autoLogoImg) {
      el.autoLogoImg.src = `/icons/agy_${detectHostTheme() === 'light' ? 'dark' : 'white'}_original.svg`;
    }

    el.previewBadgeTag.textContent =
      cfg.previewStateOverride && cfg.previewStateOverride !== 'auto'
        ? `Preview: ${preview.badgeLabel || badgeState}`
        : `Live · ${preview.badgeLabel || badgeState}`;

    if (el.previewActivityHeader) {
      el.previewActivityHeader.textContent = ACTIVITY_HEADER_MAP[activity.type] || 'PLAYING A GAME';
    }

    const fallbackLargeSrc = `/icons/agy_${variant}_${cfg.iconMode === 'split' ? 'original' : assetBadgeState}.svg`;
    const largeImgKey = String(activity.assets?.large_image || '');
    const isExternalLarge = /^https?:\/\//i.test(largeImgKey);

    if (isExternalLarge) {
      el.previewLargeImg.onerror = () => {
        el.previewLargeImg.onerror = null;
        el.previewLargeImg.src = fallbackLargeSrc;
      };
      el.previewLargeImg.src = largeImgKey;
      if (assetBadgeState === 'original') {
        el.previewSmallImg.classList.add('hidden');
      } else {
        el.previewSmallImg.src = `/icons/badge_${assetBadgeState}.svg`;
        el.previewSmallImg.classList.remove('hidden');
      }
    } else if (cfg.iconMode === 'split') {
      el.previewLargeImg.onerror = null;
      el.previewLargeImg.src = `/icons/agy_${variant}_original.svg`;
      if (assetBadgeState === 'original') {
        el.previewSmallImg.classList.add('hidden');
      } else {
        el.previewSmallImg.src = `/icons/badge_${assetBadgeState}.svg`;
        el.previewSmallImg.classList.remove('hidden');
      }
    } else {
      el.previewLargeImg.onerror = null;
      el.previewLargeImg.src = `/icons/agy_${variant}_${assetBadgeState}.svg`;
      el.previewSmallImg.classList.add('hidden');
    }
    el.previewLargeImg.title = activity.assets?.large_text || 'Google Antigravity';
    el.previewSmallImg.title = activity.assets?.small_text || preview.badgeLabel || '';

    el.previewDetails.textContent = activity.details || 'Idle · Ready';
    el.previewDetails.classList.toggle('is-link', Boolean(activity.details_url));
    el.previewDetails.title = activity.details_url || '';

    const partySize = Array.isArray(activity.party?.size) ? activity.party.size : null;
    const partySuffix = partySize && partySize.length === 2 ? ` (${partySize[0]} of ${partySize[1]})` : '';
    el.previewState.textContent = `${activity.state || 'Coding in Antigravity'}${partySuffix}`;
    el.previewState.classList.toggle('is-link', Boolean(activity.state_url));
    el.previewState.title = activity.state_url || '';

    if (el.previewMemberList) {
      const verb = ACTIVITY_VERB_MAP[activity.type] || 'Playing';
      const sdt = Number(cfg.statusDisplayType || 0);
      const memberTarget =
        sdt === 1
          ? activity.state || 'Google Antigravity'
          : sdt === 2
            ? activity.details || 'Google Antigravity'
            : 'Google Antigravity';
      el.previewMemberList.textContent = `Member list: ${verb} ${memberTarget}`;
    }
    if (cfg.timerMode === 'hidden' || !activity.timestamps?.start) {
      el.previewElapsed.classList.add('hidden');
    } else {
      el.previewElapsed.classList.remove('hidden');
      el.previewElapsed.textContent = formatElapsed(activity.timestamps.start);
    }

    if (el.previewButtons) {
      const btns = Array.isArray(activity.buttons) ? activity.buttons : [];
      el.previewButtons.innerHTML = '';
      if (btns.length > 0) {
        for (const btn of btns) {
          const link = document.createElement('a');
          link.className = 'discord-btn';
          link.textContent = btn.label || 'Open Link';
          link.href = btn.url || '#';
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.title = btn.url || '';
          el.previewButtons.appendChild(link);
        }
        el.previewButtons.classList.remove('hidden');
      } else {
        el.previewButtons.classList.add('hidden');
      }
    }
  }

  function renderAll(payload) {
    if (!payload) return;
    currentPayload = payload;
    const cfg = payload.config || {};

    renderStatusPill(payload.runtime);
    renderPreview(payload);

    el.optEnabled.checked = Boolean(cfg.enabled);
    el.optWorkspace.checked = Boolean(cfg.showWorkspace);
    if (el.optGitBranch) {
      el.optGitBranch.checked = cfg.showGitBranch !== false;
    }
    if (el.optTechStack) {
      el.optTechStack.checked = cfg.showTechStack !== false;
    }
    el.optFilename.checked = Boolean(cfg.showFileName);
    el.optModel.checked = Boolean(cfg.showModel);
    if (el.optEffortTier) {
      el.optEffortTier.checked = Boolean(cfg.showEffortTier);
    }
    if (el.optAgentFocus) {
      el.optAgentFocus.checked = Boolean(cfg.showAgentFocus);
    }
    if (el.optStepProgress) {
      el.optStepProgress.checked = cfg.showStepProgress !== false;
    }
    if (el.optSessionStats) {
      el.optSessionStats.checked = Boolean(cfg.showSessionStats);
    }
    if (el.optCacheStats) {
      el.optCacheStats.checked = Boolean(cfg.showCacheStats);
    }
    if (el.optClickableLinks) {
      el.optClickableLinks.checked = Boolean(cfg.clickableLinks);
    }
    if (el.optPlainIdle) {
      el.optPlainIdle.checked = Boolean(cfg.plainLogoWhenIdle);
    }

    // Silently keep hostTheme synced for Auto logo variant
    const detectedTheme = detectHostTheme();
    if (cfg.hostTheme !== detectedTheme && cfg.logoVariant === 'auto') {
      void fetchFn('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostTheme: detectedTheme }),
      }).catch(() => {});
    }
    if (el.optRepoButton) {
      const repoBtnOn = Boolean(cfg.showRepoButton);
      el.optRepoButton.checked = repoBtnOn;
      el.repoButtonPanel.classList.toggle('hidden', !repoBtnOn);
      if (el.inputRepoBtnLabel && document.activeElement !== el.inputRepoBtnLabel) {
        el.inputRepoBtnLabel.value = cfg.customRepoButtonLabel || '';
      }
      if (el.inputCustomBtnLabel && document.activeElement !== el.inputCustomBtnLabel) {
        el.inputCustomBtnLabel.value = cfg.customButtonLabel || '';
      }
      if (el.inputCustomBtnUrl && document.activeElement !== el.inputCustomBtnUrl) {
        el.inputCustomBtnUrl.value = cfg.customButtonUrl || '';
      }
      if (el.repoDetectedHint) {
        if (payload.preview?.workspaceRedacted) {
          el.repoDetectedHint.textContent = 'Button 1 (Auto): Hidden on private workspace.';
          el.repoDetectedHint.title = '';
        } else if (payload.preview?.repoUrl) {
          el.repoDetectedHint.textContent = `Button 1 (Auto): ${payload.preview.repoUrl}`;
          el.repoDetectedHint.title = payload.preview.repoUrl;
        } else {
          el.repoDetectedHint.textContent = 'Button 1 (Auto): No public git origin detected.';
          el.repoDetectedHint.title = '';
        }
      }
    }
    if (el.optUpdates) {
      el.optUpdates.checked = cfg.checkUpdates !== false;
    }

    if (el.updateBadge) {
      const upd = payload.update;
      if (upd?.updateAvailable && upd.latestVersion && upd.releaseUrl) {
        el.updateBadge.textContent = `v${upd.latestVersion} available`;
        el.updateBadge.href = upd.releaseUrl;
        el.updateBadge.title = `Open release v${upd.latestVersion} on GitHub`;
        el.updateBadge.classList.remove('hidden');
      } else {
        el.updateBadge.classList.add('hidden');
      }
    }

    el.stateChips.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.state === (cfg.previewStateOverride || 'auto'));
    });

    el.logoCards.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.logoVariant === (cfg.logoVariant || 'color'));
    });

    const curActType = String(cfg.activityType ?? 0);
    el.activityTypeBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.activityType === curActType);
    });

    const curDisplayType = String(cfg.statusDisplayType ?? 0);
    el.statusDisplayBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.statusDisplay === curDisplayType);
    });

    el.iconModeBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.iconMode === (cfg.iconMode || 'composite'));
    });

    if (el.formatStatusTag) {
      const hasCustomFmt = Boolean(
        cfg.customIdleText ||
          cfg.customAwayText ||
          cfg.customBlockedText ||
          cfg.customWaitingText ||
          cfg.customWorkingText ||
          cfg.customLargeImageUrl ||
          cfg.customDetailsTemplate ||
          cfg.customStateTemplate ||
          cfg.customLargeTextTemplate ||
          cfg.customSmallTextTemplate
      );
      el.formatStatusTag.textContent = hasCustomFmt ? 'Custom' : 'Default';
      if (el.inputCustomIdle && document.activeElement !== el.inputCustomIdle) {
        el.inputCustomIdle.value = cfg.customIdleText || '';
      }
      if (el.inputCustomAway && document.activeElement !== el.inputCustomAway) {
        el.inputCustomAway.value = cfg.customAwayText || '';
      }
      if (el.inputCustomBlocked && document.activeElement !== el.inputCustomBlocked) {
        el.inputCustomBlocked.value = cfg.customBlockedText || '';
      }
      if (el.inputCustomWaiting && document.activeElement !== el.inputCustomWaiting) {
        el.inputCustomWaiting.value = cfg.customWaitingText || '';
      }
      if (el.inputCustomWorking && document.activeElement !== el.inputCustomWorking) {
        el.inputCustomWorking.value = cfg.customWorkingText || '';
      }
      if (el.inputCustomLargeImg && document.activeElement !== el.inputCustomLargeImg) {
        el.inputCustomLargeImg.value = cfg.customLargeImageUrl || '';
      }
      if (el.inputTplDetails && document.activeElement !== el.inputTplDetails) {
        el.inputTplDetails.value = cfg.customDetailsTemplate || '';
      }
      if (el.inputTplState && document.activeElement !== el.inputTplState) {
        el.inputTplState.value = cfg.customStateTemplate || '';
      }
      if (el.inputTplLargeText && document.activeElement !== el.inputTplLargeText) {
        el.inputTplLargeText.value = cfg.customLargeTextTemplate || '';
      }
      if (el.inputTplSmallText && document.activeElement !== el.inputTplSmallText) {
        el.inputTplSmallText.value = cfg.customSmallTextTemplate || '';
      }
      el.tplPresetBtns.forEach((btn) => {
        const g = TEMPLATE_GALLERY[btn.dataset.tplPreset];
        const match = Boolean(
          g &&
            cfg.customDetailsTemplate === g.customDetailsTemplate &&
            cfg.customStateTemplate === g.customStateTemplate
        );
        btn.classList.toggle('is-active', match);
      });
    }

    el.timerModeBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.timerMode === (cfg.timerMode || 'uptime'));
    });

    const activePreset = detectActivePreset(cfg);
    el.presetBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.preset === activePreset);
    });

    if (el.diagVersionTag) {
      const diag = payload.diagnostics || {};
      el.diagVersionTag.textContent = `v${diag.version || payload.pluginVersion || '1.0.0'}`;
      if (diag.daemonPid) {
        const roleLabel =
          diag.leaseRole === 'standby'
            ? `Standby (owner PID ${diag.leaseHolderPid || '?'})`
            : 'Primary';
        el.diagDaemon.textContent = `PID ${diag.daemonPid} · ${roleLabel}`;
      } else {
        el.diagDaemon.textContent = 'Offline / Starting';
      }
      el.diagStatus.textContent = `${diag.statusCode || payload.runtime?.statusCode || '-'} (${diag.platform || ''} · ${diag.nodeVersion || ''})`;
      if (el.diagPipe) {
        el.diagPipe.textContent = diag.connectedPipe || 'Not connected';
        el.diagPipe.title = diag.connectedPipe || '';
      }
      if (el.diagLastSync) {
        el.diagLastSync.textContent = formatAgo(diag.lastSyncedAtMs);
      }
      el.diagDataDir.textContent = diag.dataDir || payload.paths?.dataDir || '-';
      el.diagDataDir.title = diag.dataDir || payload.paths?.dataDir || '';
      if (el.diagRawPayload) {
        el.diagRawPayload.textContent = JSON.stringify(payload.preview?.activity || {}, null, 2);
      }
      if (el.diagSyncLog) {
        const hist = Array.isArray(diag.syncHistory) ? diag.syncHistory : [];
        if (el.diagLogCount) el.diagLogCount.textContent = String(hist.length);
        el.diagSyncLog.innerHTML = '';
        if (hist.length === 0) {
          const empty = document.createElement('span');
          empty.className = 'chip-empty';
          empty.textContent = 'No Discord sync events recorded yet.';
          el.diagSyncLog.appendChild(empty);
        } else {
          for (const item of hist) {
            const row = document.createElement('div');
            row.className = 'sync-log-row';
            const time = new Date(item.atMs || Date.now()).toTimeString().slice(0, 8);
            const tSpan = document.createElement('span');
            tSpan.className = 'sync-log-time';
            tSpan.textContent = time;
            const msgSpan = document.createElement('span');
            msgSpan.className = 'sync-log-msg';
            msgSpan.textContent = `${item.status || 'Synced'} · ${item.details || '-'}`;
            msgSpan.title = [item.status, item.details, item.state].filter(Boolean).join(' | ');
            row.appendChild(tSpan);
            row.appendChild(msgSpan);
            el.diagSyncLog.appendChild(row);
          }
        }
      }
    }

    const curPipe = String(cfg.discordPipeSlot ?? 'auto');
    el.pipeSlotBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.pipeSlot === curPipe);
    });

    const curSyncSec = String(cfg.syncIntervalSec || 3);
    el.syncSecBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.syncSec === curSyncSec);
    });

    if (el.snoozeDesc && el.btnSnoozeResume) {
      const rem = formatSnoozeRemaining(cfg.snoozeUntilMs);
      if (rem) {
        el.snoozeDesc.textContent = `Snoozed · auto-resumes in ${rem}`;
        el.btnSnoozeResume.classList.remove('hidden');
      } else {
        el.snoozeDesc.textContent = 'Quick pause & auto-resume later';
        el.btnSnoozeResume.classList.add('hidden');
      }
    }

    if (el.optAway) {
      el.optAway.checked = Boolean(cfg.awayEnabled);
      el.awayMinutesPanel.classList.toggle('hidden', !cfg.awayEnabled);
      const curAway = String(cfg.awayMinutes || 5);
      el.awayMinBtns.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.awayMin === curAway);
      });
    }

    if (el.optIdleHide) {
      el.optIdleHide.checked = Boolean(cfg.idleHideEnabled);
      el.idleMinutesPanel.classList.toggle('hidden', !cfg.idleHideEnabled);
      const curMin = String(cfg.idleHideMinutes || 15);
      el.idleMinBtns.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.idleMin === curMin);
      });
    }

    if (el.optQuietHours) {
      el.optQuietHours.checked = Boolean(cfg.quietHoursEnabled);
      el.quietHoursPanel.classList.toggle('hidden', !cfg.quietHoursEnabled);
      if (el.inputQuietStart && document.activeElement !== el.inputQuietStart) {
        el.inputQuietStart.value = cfg.quietHoursStart || '09:00';
      }
      if (el.inputQuietEnd && document.activeElement !== el.inputQuietEnd) {
        el.inputQuietEnd.value = cfg.quietHoursEnd || '17:00';
      }
    }

    if (el.optBlacklist) {
      const enabledBl = Boolean(cfg.workspaceBlacklistEnabled);
      const filterMode = cfg.workspaceFilterMode === 'allowlist' ? 'allowlist' : 'blacklist';
      const list = Array.isArray(cfg.workspaceBlacklist) ? cfg.workspaceBlacklist : [];
      el.optBlacklist.checked = enabledBl;
      el.blacklistPanel.classList.toggle('hidden', !enabledBl);
      el.filterModeBtns.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.filterMode === filterMode);
      });
      if (el.filterDescText) {
        el.filterDescText.textContent =
          filterMode === 'allowlist'
            ? 'Hide ALL folders except listed public workspaces'
            : 'Auto-redact listed folders, branch, stack & links';
      }

      const curWs = payload.preview?.workspaceName || '';
      const alreadyListed = list.some((r) => r.toLowerCase() === curWs.toLowerCase());
      if (curWs && !alreadyListed) {
        el.btnHideCurrentWs.textContent =
          filterMode === 'allowlist'
            ? `+ Allow current workspace "${curWs}"`
            : `+ Hide current workspace "${curWs}"`;
        el.btnHideCurrentWs.dataset.ws = curWs;
        el.btnHideCurrentWs.classList.remove('hidden');
      } else {
        el.btnHideCurrentWs.classList.add('hidden');
      }

      el.blacklistChips.innerHTML = '';
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'chip-empty';
        empty.textContent =
          filterMode === 'allowlist'
            ? 'No allowed folders yet (all workspaces hidden).'
            : 'No private folders added yet.';
        el.blacklistChips.appendChild(empty);
      } else {
        for (const item of list) {
          const chip = document.createElement('span');
          chip.className = 'rule-chip';
          const txt = document.createElement('span');
          txt.textContent = item;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'rule-chip-remove';
          rm.textContent = '×';
          rm.title = `Remove ${item}`;
          rm.addEventListener('click', () => {
            const next = list.filter((x) => x !== item);
            void apiPatchConfig({ workspaceBlacklist: next });
          });
          chip.appendChild(txt);
          chip.appendChild(rm);
          el.blacklistChips.appendChild(chip);
        }
      }
    }

    if (el.aliasChips) {
      const aliases = cfg.workspaceAliases && typeof cfg.workspaceAliases === 'object' ? cfg.workspaceAliases : {};
      const entries = Object.entries(aliases);
      if (el.aliasCountTag) el.aliasCountTag.textContent = String(entries.length);
      el.aliasChips.innerHTML = '';
      if (entries.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'chip-empty';
        empty.textContent = 'No workspace aliases yet.';
        el.aliasChips.appendChild(empty);
      } else {
        for (const [folderKey, aliasVal] of entries) {
          const chip = document.createElement('span');
          chip.className = 'rule-chip';
          const txt = document.createElement('span');
          txt.textContent = `${folderKey} → ${aliasVal}`;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'rule-chip-remove';
          rm.textContent = '×';
          rm.title = `Remove alias for ${folderKey}`;
          rm.addEventListener('click', () => {
            const next = { ...aliases };
            delete next[folderKey];
            void apiPatchConfig({ workspaceAliases: next });
          });
          chip.appendChild(txt);
          chip.appendChild(rm);
          el.aliasChips.appendChild(chip);
        }
      }
    }

    if (el.activeWsPresetTag) {
      const applied = payload.preview?.appliedWorkspacePreset || '';
      if (applied) {
        el.activeWsPresetTag.textContent = `Auto: ${applied.charAt(0).toUpperCase() + applied.slice(1)}`;
        el.activeWsPresetTag.classList.remove('hidden');
      } else {
        el.activeWsPresetTag.classList.add('hidden');
      }
    }

    if (el.wsPresetChips) {
      const wsPresets = cfg.workspacePresets && typeof cfg.workspacePresets === 'object' ? cfg.workspacePresets : {};
      const entries = Object.entries(wsPresets);
      if (el.wsPresetCountTag) el.wsPresetCountTag.textContent = String(entries.length);
      el.wsPresetChips.innerHTML = '';
      if (entries.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'chip-empty';
        empty.textContent = 'No per-workspace preset rules yet.';
        el.wsPresetChips.appendChild(empty);
      } else {
        for (const [folderKey, presetVal] of entries) {
          const chip = document.createElement('span');
          chip.className = 'rule-chip';
          const txt = document.createElement('span');
          const prettyPreset = presetVal.charAt(0).toUpperCase() + presetVal.slice(1);
          txt.textContent = `${folderKey} → ${prettyPreset}`;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'rule-chip-remove';
          rm.textContent = '×';
          rm.title = `Remove auto-preset for ${folderKey}`;
          rm.addEventListener('click', () => {
            const next = { ...wsPresets };
            delete next[folderKey];
            void apiPatchConfig({ workspacePresets: next });
          });
          chip.appendChild(txt);
          chip.appendChild(rm);
          el.wsPresetChips.appendChild(chip);
        }
      }
    }

    const errMsg = payload.runtime?.lastError || '';
    if (errMsg && cfg.enabled && !payload.runtime?.connected) {
      el.errorBanner.textContent = errMsg;
      el.errorBanner.classList.remove('hidden');
    } else {
      el.errorBanner.classList.add('hidden');
    }
  }

  async function apiGetStatus() {
    const res = await fetchFn('/api/status', {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPatchConfig(patch) {
    const res = await fetchFn('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderAll(data);
    showToast('Saved');
  }

  el.optEnabled.addEventListener('change', () => {
    void apiPatchConfig({ enabled: el.optEnabled.checked });
  });
  el.optWorkspace.addEventListener('change', () => {
    void apiPatchConfig({ showWorkspace: el.optWorkspace.checked });
  });
  if (el.optGitBranch) {
    el.optGitBranch.addEventListener('change', () => {
      void apiPatchConfig({ showGitBranch: el.optGitBranch.checked });
    });
  }
  if (el.optTechStack) {
    el.optTechStack.addEventListener('change', () => {
      void apiPatchConfig({ showTechStack: el.optTechStack.checked });
    });
  }
  el.optFilename.addEventListener('change', () => {
    void apiPatchConfig({ showFileName: el.optFilename.checked });
  });
  el.optModel.addEventListener('change', () => {
    void apiPatchConfig({ showModel: el.optModel.checked });
  });
  if (el.optEffortTier) {
    el.optEffortTier.addEventListener('change', () => {
      void apiPatchConfig({ showEffortTier: el.optEffortTier.checked });
    });
  }
  if (el.optAgentFocus) {
    el.optAgentFocus.addEventListener('change', () => {
      void apiPatchConfig({ showAgentFocus: el.optAgentFocus.checked });
    });
  }
  if (el.optStepProgress) {
    el.optStepProgress.addEventListener('change', () => {
      void apiPatchConfig({ showStepProgress: el.optStepProgress.checked });
    });
  }
  if (el.optSessionStats) {
    el.optSessionStats.addEventListener('change', () => {
      void apiPatchConfig({ showSessionStats: el.optSessionStats.checked });
    });
  }
  if (el.optCacheStats) {
    el.optCacheStats.addEventListener('change', () => {
      void apiPatchConfig({ showCacheStats: el.optCacheStats.checked });
    });
  }
  if (el.optRepoButton) {
    el.optRepoButton.addEventListener('change', () => {
      void apiPatchConfig({ showRepoButton: el.optRepoButton.checked });
    });
  }
  if (el.optClickableLinks) {
    el.optClickableLinks.addEventListener('change', () => {
      void apiPatchConfig({ clickableLinks: el.optClickableLinks.checked });
    });
  }
  if (el.optPlainIdle) {
    el.optPlainIdle.addEventListener('change', () => {
      void apiPatchConfig({ plainLogoWhenIdle: el.optPlainIdle.checked });
    });
  }
  function saveCustomButtonUrl() {
    const url = String(el.inputCustomBtnUrl?.value || '').trim();
    const label = String(el.inputCustomBtnLabel?.value || '').trim().slice(0, 32);
    const repoLabel = String(el.inputRepoBtnLabel?.value || '').trim().slice(0, 32);
    if (url && !/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(url)) {
      showToast('Use https://...');
      return;
    }
    void apiPatchConfig({ customButtonUrl: url, customButtonLabel: label, customRepoButtonLabel: repoLabel });
  }
  if (el.btnSaveCustomUrl) {
    el.btnSaveCustomUrl.addEventListener('click', saveCustomButtonUrl);
  }
  [el.inputRepoBtnLabel, el.inputCustomBtnUrl, el.inputCustomBtnLabel].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveCustomButtonUrl();
      }
    });
  });
  if (el.optUpdates) {
    el.optUpdates.addEventListener('change', () => {
      void apiPatchConfig({ checkUpdates: el.optUpdates.checked });
    });
  }

  el.stateChips.forEach((btn) => {
    btn.addEventListener('click', () => {
      void apiPatchConfig({ previewStateOverride: btn.dataset.state });
    });
  });

  el.logoCards.forEach((btn) => {
    btn.addEventListener('click', () => {
      const variant = btn.dataset.logoVariant;
      const patch = variant === 'auto'
        ? { logoVariant: 'auto', hostTheme: detectHostTheme() }
        : { logoVariant: variant };
      void apiPatchConfig(patch);
    });
  });

  el.activityTypeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number.parseInt(btn.dataset.activityType || '0', 10);
      void apiPatchConfig({ activityType: val });
    });
  });

  el.statusDisplayBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number.parseInt(btn.dataset.statusDisplay || '0', 10);
      void apiPatchConfig({ statusDisplayType: val });
    });
  });

  el.pipeSlotBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = btn.dataset.pipeSlot || 'auto';
      const val = raw === 'auto' ? 'auto' : Number.parseInt(raw, 10);
      void apiPatchConfig({ discordPipeSlot: val });
    });
  });

  el.syncSecBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = Number.parseInt(btn.dataset.syncSec || '3', 10);
      void apiPatchConfig({ syncIntervalSec: sec });
    });
  });

  el.snoozeMinBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number.parseInt(btn.dataset.snoozeMin || '15', 10);
      void apiPatchConfig({ snoozeUntilMs: Date.now() + mins * 60_000 }).then(() =>
        showToast(`Snoozed ${mins}m`)
      );
    });
  });
  if (el.btnSnoozeResume) {
    el.btnSnoozeResume.addEventListener('click', () => {
      void apiPatchConfig({ snoozeUntilMs: 0 }).then(() => showToast('Resumed'));
    });
  }

  el.tplPresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = TEMPLATE_GALLERY[btn.dataset.tplPreset];
      if (!tpl) return;
      void apiPatchConfig(tpl).then(() => showToast(`Template: ${btn.textContent}`));
    });
  });

  el.iconModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      void apiPatchConfig({ iconMode: btn.dataset.iconMode });
    });
  });

  if (el.inputTplDetails) {
    el.inputTplDetails.addEventListener('focus', () => {
      lastFocusedTplInput = el.inputTplDetails;
    });
  }
  if (el.inputTplState) {
    el.inputTplState.addEventListener('focus', () => {
      lastFocusedTplInput = el.inputTplState;
    });
  }
  if (el.inputTplLargeText) {
    el.inputTplLargeText.addEventListener('focus', () => {
      lastFocusedTplInput = el.inputTplLargeText;
    });
  }
  if (el.inputTplSmallText) {
    el.inputTplSmallText.addEventListener('focus', () => {
      lastFocusedTplInput = el.inputTplSmallText;
    });
  }
  el.varChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const target = lastFocusedTplInput || el.inputTplState;
      if (!target) return;
      const token = chip.dataset.tplVar || '';
      const cur = target.value;
      const sep = cur && !cur.endsWith(' ') ? ' ' : '';
      target.value = `${cur}${sep}${token}`;
      target.focus();
    });
  });
  function saveFormatConfig() {
    const customImg = String(el.inputCustomLargeImg?.value || '').trim();
    if (customImg && !/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(customImg)) {
      showToast('Icon URL: use https://...');
      return;
    }
    void apiPatchConfig({
      customIdleText: String(el.inputCustomIdle?.value || '').trim(),
      customAwayText: String(el.inputCustomAway?.value || '').trim(),
      customBlockedText: String(el.inputCustomBlocked?.value || '').trim(),
      customWaitingText: String(el.inputCustomWaiting?.value || '').trim(),
      customWorkingText: String(el.inputCustomWorking?.value || '').trim(),
      customLargeImageUrl: customImg,
      customDetailsTemplate: String(el.inputTplDetails?.value || '').trim(),
      customStateTemplate: String(el.inputTplState?.value || '').trim(),
      customLargeTextTemplate: String(el.inputTplLargeText?.value || '').trim(),
      customSmallTextTemplate: String(el.inputTplSmallText?.value || '').trim(),
    });
  }
  if (el.btnSaveFormat) {
    el.btnSaveFormat.addEventListener('click', saveFormatConfig);
  }
  if (el.btnClearFormat) {
    el.btnClearFormat.addEventListener('click', () => {
      void apiPatchConfig({
        customIdleText: '',
        customAwayText: '',
        customBlockedText: '',
        customWaitingText: '',
        customWorkingText: '',
        customLargeImageUrl: '',
        customDetailsTemplate: '',
        customStateTemplate: '',
        customLargeTextTemplate: '',
        customSmallTextTemplate: '',
      });
    });
  }
  [
    el.inputCustomIdle,
    el.inputCustomAway,
    el.inputCustomBlocked,
    el.inputCustomWaiting,
    el.inputCustomWorking,
    el.inputCustomLargeImg,
    el.inputTplDetails,
    el.inputTplState,
    el.inputTplLargeText,
    el.inputTplSmallText,
  ].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveFormatConfig();
      }
    });
  });

  el.timerModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      void apiPatchConfig({ timerMode: btn.dataset.timerMode });
    });
  });

  el.presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const patch = PRESETS[btn.dataset.preset];
      if (!patch) return;
      void apiPatchConfig(patch).then(() => showToast(`Preset: ${btn.textContent}`));
    });
  });

  if (el.btnReconnect) {
    el.btnReconnect.addEventListener('click', async () => {
      try {
        const res = await fetchFn('/api/reconnect', { method: 'POST' });
        if (res.ok) {
          const data = await res.json();
          renderAll(data);
          showToast('Reconnecting...');
        }
      } catch {
        showToast('Reconnect failed');
      }
    });
  }

  if (el.btnResetDefaults) {
    el.btnResetDefaults.addEventListener('click', async () => {
      try {
        const res = await fetchFn('/api/reset', { method: 'POST' });
        if (res.ok) {
          const data = await res.json();
          renderAll(data);
          showToast('Reset to defaults');
        }
      } catch {
        showToast('Reset failed');
      }
    });
  }

  if (el.btnCopyDebug) {
    el.btnCopyDebug.addEventListener('click', async () => {
      const p = currentPayload || {};
      const cfg = p.config || {};
      const diag = p.diagnostics || {};
      // Sanitized snapshot safe for public GitHub Issues (no private workspace names/URLs)
      const debugPayload = {
        plugin: 'discord-rpc',
        version: diag.version || p.pluginVersion || '1.0.0',
        platform: diag.platform || '',
        nodeVersion: diag.nodeVersion || '',
        statusCode: diag.statusCode || p.runtime?.statusCode || '',
        connected: Boolean(p.runtime?.connected),
        daemonPid: diag.daemonPid || 0,
        leaseRole: diag.leaseRole || 'unknown',
        badgeState: p.preview?.badgeState || 'idle',
        settings: {
          enabled: Boolean(cfg.enabled),
          activityType: cfg.activityType ?? 0,
          showWorkspace: Boolean(cfg.showWorkspace),
          showGitBranch: cfg.showGitBranch !== false,
          showTechStack: cfg.showTechStack !== false,
          showFileName: Boolean(cfg.showFileName),
          showModel: Boolean(cfg.showModel),
          showAgentFocus: Boolean(cfg.showAgentFocus),
          showStepProgress: cfg.showStepProgress !== false,
          showSessionStats: Boolean(cfg.showSessionStats),
          showRepoButton: Boolean(cfg.showRepoButton),
          hasCustomFormat: Boolean(cfg.customIdleText || cfg.customDetailsTemplate || cfg.customStateTemplate),
          timerMode: cfg.timerMode || 'uptime',
          idleHideEnabled: Boolean(cfg.idleHideEnabled),
          idleHideMinutes: cfg.idleHideMinutes || 15,
          quietHoursEnabled: Boolean(cfg.quietHoursEnabled),
          workspaceBlacklistEnabled: Boolean(cfg.workspaceBlacklistEnabled),
          workspaceFilterMode: cfg.workspaceFilterMode || 'blacklist',
          blacklistRuleCount: Array.isArray(cfg.workspaceBlacklist) ? cfg.workspaceBlacklist.length : 0,
          logoVariant: cfg.logoVariant || 'color',
          iconMode: cfg.iconMode || 'composite',
        },
      };
      const text = JSON.stringify(debugPayload, null, 2);
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        showToast('Debug info copied');
      } catch {
        showToast('Copy failed');
      }
    });
  }

  if (el.btnExportConfig) {
    el.btnExportConfig.addEventListener('click', () => {
      const cfg = currentPayload?.config;
      if (!cfg) return;
      const blob = new Blob([JSON.stringify(cfg, null, 2) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'antigravity-discord-rpc-config.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Config exported');
    });
  }

  if (el.btnImportConfig && el.inputImportFile) {
    el.btnImportConfig.addEventListener('click', () => {
      el.inputImportFile.value = '';
      el.inputImportFile.click();
    });
    el.inputImportFile.addEventListener('change', async () => {
      const file = el.inputImportFile.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const res = await fetchFn('/api/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(parsed),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        renderAll(data);
        showToast('Config imported');
      } catch {
        showToast('Invalid JSON file');
      }
    });
  }

  if (el.optAway) {
    el.optAway.addEventListener('change', () => {
      void apiPatchConfig({ awayEnabled: el.optAway.checked });
    });
  }
  el.awayMinBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number.parseInt(btn.dataset.awayMin || '5', 10);
      void apiPatchConfig({ awayMinutes: mins });
    });
  });

  function addWorkspaceAlias() {
    const folder = String(el.inputAliasFolder?.value || '').trim();
    const alias = String(el.inputAliasName?.value || '').trim();
    if (!folder || !alias) {
      showToast('Enter folder & alias');
      return;
    }
    const existing =
      currentPayload?.config?.workspaceAliases && typeof currentPayload.config.workspaceAliases === 'object'
        ? currentPayload.config.workspaceAliases
        : {};
    el.inputAliasFolder.value = '';
    el.inputAliasName.value = '';
    void apiPatchConfig({ workspaceAliases: { ...existing, [folder]: alias } });
  }
  if (el.btnAddAlias) {
    el.btnAddAlias.addEventListener('click', addWorkspaceAlias);
  }
  [el.inputAliasFolder, el.inputAliasName].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addWorkspaceAlias();
      }
    });
  });

  function addWorkspacePresetRule() {
    const folder = String(el.inputWsPresetFolder?.value || '').trim();
    const preset = String(el.selectWsPresetMode?.value || 'stealth').trim().toLowerCase();
    if (!folder) {
      showToast('Enter folder or pattern');
      return;
    }
    const existing =
      currentPayload?.config?.workspacePresets && typeof currentPayload.config.workspacePresets === 'object'
        ? currentPayload.config.workspacePresets
        : {};
    el.inputWsPresetFolder.value = '';
    void apiPatchConfig({ workspacePresets: { ...existing, [folder]: preset } });
  }
  if (el.btnAddWsPreset) {
    el.btnAddWsPreset.addEventListener('click', addWorkspacePresetRule);
  }
  if (el.inputWsPresetFolder) {
    el.inputWsPresetFolder.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addWorkspacePresetRule();
      }
    });
  }

  if (el.optIdleHide) {
    el.optIdleHide.addEventListener('change', () => {
      void apiPatchConfig({ idleHideEnabled: el.optIdleHide.checked });
    });
  }

  el.idleMinBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number.parseInt(btn.dataset.idleMin || '15', 10);
      void apiPatchConfig({ idleHideMinutes: mins });
    });
  });

  if (el.optQuietHours) {
    el.optQuietHours.addEventListener('change', () => {
      void apiPatchConfig({ quietHoursEnabled: el.optQuietHours.checked });
    });
  }
  if (el.inputQuietStart) {
    el.inputQuietStart.addEventListener('change', () => {
      if (el.inputQuietStart.value) {
        void apiPatchConfig({ quietHoursStart: el.inputQuietStart.value });
      }
    });
  }
  if (el.inputQuietEnd) {
    el.inputQuietEnd.addEventListener('change', () => {
      if (el.inputQuietEnd.value) {
        void apiPatchConfig({ quietHoursEnd: el.inputQuietEnd.value });
      }
    });
  }

  if (el.optBlacklist) {
    el.optBlacklist.addEventListener('change', () => {
      void apiPatchConfig({ workspaceBlacklistEnabled: el.optBlacklist.checked });
    });
  }

  el.filterModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      void apiPatchConfig({ workspaceFilterMode: btn.dataset.filterMode });
    });
  });

  function addBlacklistRule(rawVal) {
    const val = String(rawVal || '').trim();
    if (!val) return;
    const existing = Array.isArray(currentPayload?.config?.workspaceBlacklist)
      ? currentPayload.config.workspaceBlacklist
      : [];
    if (existing.some((x) => x.toLowerCase() === val.toLowerCase())) {
      el.inputBlacklist.value = '';
      return;
    }
    el.inputBlacklist.value = '';
    void apiPatchConfig({ workspaceBlacklist: [...existing, val] });
  }

  if (el.btnAddBlacklist) {
    el.btnAddBlacklist.addEventListener('click', () => {
      addBlacklistRule(el.inputBlacklist.value);
    });
  }

  if (el.inputBlacklist) {
    el.inputBlacklist.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addBlacklistRule(el.inputBlacklist.value);
      }
    });
  }

  if (el.btnHideCurrentWs) {
    el.btnHideCurrentWs.addEventListener('click', () => {
      addBlacklistRule(el.btnHideCurrentWs.dataset.ws || '');
    });
  }

  // Poll status every 3s and tick elapsed timer every 1s
  async function refresh() {
    try {
      const data = await apiGetStatus();
      renderAll(data);
    } catch {
      // Transient sidecar hiccup
    }
  }

  void refresh();
  setInterval(refresh, 3000);
  setInterval(() => {
    if (currentPayload?.preview?.activity?.timestamps?.start) {
      el.previewElapsed.textContent = formatElapsed(currentPayload.preview.activity.timestamps.start);
    }
  }, 1000);
})();
