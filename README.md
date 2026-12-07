<div align="center">

<img src="assets/logo.svg" alt="Antigravity Discord Rich Presence Logo" width="84" />

# Antigravity Discord Rich Presence (`discord-rpc`)

Plug-and-play, zero-dependency local Discord Rich Presence plugin for **Google Antigravity** (Desktop 2.0, IDE, and CLI).

Shows live agent status (`Working`, `Blocked`, `Waiting`, `Idle`), active workspace, file being edited, AI model name, and continuous uptime directly on your Discord profile — with a native theme-adaptive sidebar control panel.

<br />

<img src="assets/discord/preview_sheet.png" alt="Antigravity Official Logo Variants and 4 State Badges" width="100%" />

</div>

---

## Features

- **Plug-and-Play Out of the Box:** Ships with a pre-configured public Discord Application ID and all 19 hosted Art Assets (`Full Color`, `White`, `One Color Light` × 5 states + 4 standalone badges) — no Discord Developer Portal setup required.
- **0 Context Tokens & Zero Per-Tool Latency:** Runs a zero-tool MCP keep-alive daemon (`tools/list` returns `[]`) and hooks only `SessionStart`, `PreInvocation`, and `Stop` (never blocks `read_file` or `agy-fast`). Automatically clears your Discord status when Antigravity exits or the plugin is disabled.
- **Theme-Adaptive Sidebar Panel (`Discord RPC`) with 4-Tab Pill Navigation (`Display` · `Format` · `Privacy` · `System`):**
  - Always-visible **Live Discord Preview** card with interactive state preview (`Auto`, `Working`, `Blocked`, `Waiting`, `Idle`, `Original`), native `(current of total)` progress preview, member-list text preview, hover tooltips, clickable link preview, and live button preview
  - **`Display` tab:** Compact 2-column grid for **Rich Presence**, **Workspace** (with multi-root `(+N more)` support), **Git Branch** (smart truncation + merge/rebase + unpushed `*` + worktree detection), **Tech Stack**, **Active File** (auto-redacts secrets like `.env`/`*.pem`, disambiguates `api/index.ts`, smart role & language fallback), **AI Model**, **Effort Tier** (`XHigh` / `Thinking`), **Agent Focus** (`update_focus` + active step title fallback), **Step Progress** (`party.size` for checklists & active swarms), **Session Stats** (`Turn · ctx`), **Cache Hit %**, **Profile Buttons** (customizable 1st repo button label + optional 2nd custom button), **Clickable Links** (`details_url` / `state_url` / `large_url` / `small_url`), and **Update Alerts**, plus **Activity Type** (`Playing` / `Listening` / `Watching` / `Competing`), **Member List** (`status_display_type`), **Logo Style** (`Color` / `White` / `Light` / `Auto Theme`), **Badge Icon Style**, and **Plain Logo When Idle**
  - **`Format` tab:** **1-Click Template Gallery** (`Minimalist` / `Git Dev` / `Agentic Flex` / `Zen`), custom state texts (**Idle**, **Away**, **Blocked**, **Waiting**, **Thinking**), optional external **Custom Icon URL** (`https://...`), and **Line 1 / Line 2 / Logo Tooltip / Small Badge Tooltip templates** using 20 variables (`{action}`, `{workspace}`, `{branch}`, `{stack}`, `{model}`, `{effort}`, `{file}`, `{folder}`, `{lang}`, `{turns}`, `{ctx}`, `{out}`, `{cache}`, `{skill}`, `{mode}`, `{step}`, `{progress}`, `{worktree}`, `{surface}`, `{focus}`)
  - **`Privacy` tab:** 1-click **Quick Presets** (`Full` / `Balanced` / `Stealth`), **Timer Display** (`Uptime` / `Session` / `Task` / `Off`), **Temporary Snooze** (`15m` / `30m` / `1h` with auto-resume), **2-Stage Idle** (**Auto-Away** → **Auto-Hide**), **Quiet Hours**, **Workspace Privacy Filter** (**Blacklist** / **Allowlist**), **Workspace Aliases**, and **Auto-Preset by Workspace**
  - **`System` tab:** Daemon PID, lease role (`Primary` / `Standby`), connected IPC pipe, **Last Sync** timer, **Discord Pipe Slot** selector (`Auto` / `0–3`), **Sync Interval** anti-flicker throttle (`3s` / `5s` / `10s`), **Raw IPC Payload (`SET_ACTIVITY`)** live inspector, **Recent Sync Log** (last 8 transitions), plus 1-click **Reconnect**, **Copy Debug**, **Reset**, and **Export / Import Config JSON**
- **Antigravity-Exclusive Activity Intelligence & Secret Guard (Always-On):** Automatically redacts sensitive files (`.env`, `*.pem`, `*.key`, `credentials.*`, `.npmrc`), disambiguates generic filenames (`dashboard/page.tsx`, `api/index.ts`), distinguishes file roles (`Writing Tests`, `Writing Docs`, `Editing CI/CD`, `Editing Dependencies`, `Editing Database Schema`), cleans chained model suffixes, classifies **terminal command intents**, detects **Skill activations**, **Artifact drafting**, **Slash command modes** & **Compaction (`/compact`)**, **Parallel Subagents**, **Swarm worker progress**, **Git merge/rebase/worktree/unpushed**, **project tech stacks & plugin versions**, and **MCP server tools** — with zero subprocess overhead.
- **Multi-Instance Safe:** Built-in cooperative lease guard prevents Antigravity Desktop, IDE, and CLI from fighting over Discord IPC when opened simultaneously.
- **Notify-Only Update Badge:** Optionally checks GitHub Releases every 6 hours and displays a non-intrusive badge in the panel header without ever auto-overwriting local files (can be toggled off anytime).
- **Zero Dependencies & Cross-Platform:** Pure Node.js ESM (`no npm install`), supports Windows (`\\.\pipe\discord-ipc-*`), macOS, and Linux.

---

## Installation

Keep the folder name as `discord-rpc`. **No `npm install` is needed.**

### One-Line Install (Recommended)

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/Zakkkk223/antigravity-discord-rpc/main/install.ps1 | iex
```

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/Zakkkk223/antigravity-discord-rpc/main/install.sh | sh
```

### Manual Git Clone or Release ZIP

**Windows (PowerShell):**
```powershell
git clone https://github.com/Zakkkk223/antigravity-discord-rpc.git "$env:USERPROFILE\.gemini\config\plugins\discord-rpc"
```

**macOS / Linux:**
```bash
git clone https://github.com/Zakkkk223/antigravity-discord-rpc.git ~/.gemini/config/plugins/discord-rpc
```

**Release ZIP:** Download `discord-rpc.zip` from [GitHub Releases](https://github.com/Zakkkk223/antigravity-discord-rpc/releases/latest) and extract into `~/.gemini/config/plugins/` (so the path resolves to `~/.gemini/config/plugins/discord-rpc`).

### Antigravity CLI (`agy`)
```bash
agy plugin install ./discord-rpc
agy plugin enable discord-rpc
```

---

## Usage

1. Make sure **Discord Desktop** is running (browser Discord does not expose local IPC).
2. In Discord, enable **User Settings → Activity Privacy → Share your detected activities with others**.
3. Open **Customizations → Installed** in Antigravity and make sure **Discord Rich Presence** (`discord-rpc`) is enabled (restart Antigravity once after first install).
4. Open the **Discord RPC** panel in Antigravity's right sidebar to customize your logo theme, privacy toggles, or preview badges live.

*(Local settings and runtime state are stored separately in `~/.gemini/antigravity/plugin_data/discord-rpc/`, so the plugin folder stays clean for updates or sharing.)*

---

## Development & Tests

```bash
node --test test/rpc.test.mjs
agy plugin validate --strict .
```

## Disclaimer & License

This is an **unofficial community plugin** and is not affiliated with, endorsed by, or sponsored by Google or Discord. All product names, logos, and brands are property of their respective owners.

Licensed under the [MIT License](LICENSE).
