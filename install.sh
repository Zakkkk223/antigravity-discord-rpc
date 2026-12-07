#!/usr/bin/env sh
set -eu

ACTION="${1:-install}"
REPO="${DISCORD_RPC_REPO:-https://github.com/Zakkkk223/antigravity-discord-rpc.git}"
PLUGINS_ROOT="${HOME}/.gemini/config/plugins"
TARGET_DIR="${PLUGINS_ROOT}/discord-rpc"
DATA_DIR="${HOME}/.gemini/antigravity/plugin_data/discord-rpc"

SCRIPT_DIR=""
if [ -n "${0:-}" ] && [ -f "$0" ]; then
  SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
fi

if [ "$ACTION" = "uninstall" ]; then
  if command -v agy >/dev/null 2>&1; then
    agy plugin disable discord-rpc >/dev/null 2>&1 || true
  fi
  if [ -d "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
    printf "Removed plugin directory: %s\n" "$TARGET_DIR"
  else
    printf "Plugin directory not found: %s\n" "$TARGET_DIR"
  fi
  printf "Note: Local settings remain in %s (remove manually for a full wipe).\n" "$DATA_DIR"
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  printf "Error: Node.js (>= 20) is required.\n" >&2
  exit 1
fi

mkdir -p "$PLUGINS_ROOT"

if [ -n "$SCRIPT_DIR" ] && [ -f "${SCRIPT_DIR}/plugin.json" ] && [ -f "${SCRIPT_DIR}/scripts/daemon.mjs" ]; then
  if [ "$SCRIPT_DIR" = "$TARGET_DIR" ]; then
    printf "Plugin is already in target directory: %s\n" "$TARGET_DIR"
  else
    mkdir -p "$TARGET_DIR"
    for item in plugin.json mcp_config.json hooks.json README.md LICENSE assets scripts shared sidecars test; do
      if [ -e "${SCRIPT_DIR}/${item}" ]; then
        rm -rf "${TARGET_DIR}/${item}"
        cp -R "${SCRIPT_DIR}/${item}" "${TARGET_DIR}/${item}"
      fi
    done
    printf "Installed discord-rpc from local source to %s\n" "$TARGET_DIR"
  fi
else
  case "$REPO" in
    *"<your-username>"*|*"<your-repo>"*)
      printf "Error: Repository URL placeholder is not configured. Set DISCORD_RPC_REPO or run install.sh from a local clone.\n" >&2
      exit 1
      ;;
  esac

  if command -v git >/dev/null 2>&1; then
    if [ "$ACTION" = "update" ] && [ -d "${TARGET_DIR}/.git" ]; then
      git -C "$TARGET_DIR" pull --ff-only
      printf "Updated discord-rpc via git pull.\n"
    else
      rm -rf "$TARGET_DIR"
      git clone --depth 1 --single-branch "$REPO" "$TARGET_DIR"
      printf "Cloned discord-rpc into %s\n" "$TARGET_DIR"
    fi
  elif command -v curl >/dev/null 2>&1 && command -v unzip >/dev/null 2>&1; then
    ZIP_URL="$(printf "%s" "$REPO" | sed 's/\.git$//')/releases/latest/download/discord-rpc.zip"
    TMP_ZIP="$(mktemp /tmp/discord-rpc-XXXXXX.zip)"
    trap 'rm -f "$TMP_ZIP"' EXIT
    printf "Git not found; downloading release archive from %s ...\n" "$ZIP_URL"
    curl -fsSL "$ZIP_URL" -o "$TMP_ZIP"
    rm -rf "$TARGET_DIR"
    unzip -qo "$TMP_ZIP" -d "$PLUGINS_ROOT"
    printf "Extracted discord-rpc into %s\n" "$TARGET_DIR"
  else
    printf "Error: Need either 'git' or 'curl' + 'unzip' to download discord-rpc.\n" >&2
    exit 1
  fi
fi

if command -v agy >/dev/null 2>&1; then
  agy plugin validate --strict "$TARGET_DIR" || true
  agy plugin enable discord-rpc || true
fi

printf "\nInstallation complete!\n"
printf "  1. Open Discord Desktop (with Activity Privacy enabled).\n"
printf "  2. Restart Antigravity once (or toggle 'discord-rpc' in Customizations -> Installed).\n"
printf "  3. Open the 'Discord RPC' panel in the right sidebar to customize logo & privacy toggles.\n"
