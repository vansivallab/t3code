#!/usr/bin/env bash
# Builds this checkout into a namespaced T3 Code app: an unsigned Apple silicon build whose name,
# app ID, T3 home, Electron data, and Keychain item all carry the namespace, so it runs beside the
# official app and dev builds without sharing state. See packages/shared/src/desktopNamespace.ts.
#
# Namespace "vansi" (the default) builds "T3 Code (Vansi)": com.t3tools.t3code.vansi, ~/.t3-vansi,
# ~/Library/Application Support/t3code-vansi, and Keychain item "t3code-vansi Safe Storage".
#
#   scripts/fork/build-mac-app.sh                  build into release/<namespace>/
#   scripts/fork/build-mac-app.sh --install        build, then replace /Applications/T3 Code (<Label>).app
#   scripts/fork/build-mac-app.sh --install-only   reinstall the last build without rebuilding
#   scripts/fork/build-mac-app.sh --import-data    once, before the first --install: copy your threads
#   scripts/fork/build-mac-app.sh --namespace NAME ...   another namespace (or T3CODE_DESKTOP_NAMESPACE)
#
# --install quits the app it replaces, so don't run it from a thread inside that app.
set -euo pipefail

NAMESPACE="${T3CODE_DESKTOP_NAMESPACE:-vansi}"
build=1 install=0 import_data=0
while (( $# > 0 )); do
  case "$1" in
    --install) install=1 ;;
    --install-only) install=1 build=0 ;;
    --import-data) import_data=1 build=0 ;;
    --namespace) NAMESPACE="${2:?--namespace needs a value}"; shift ;;
    -h|--help) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)" >&2; exit 1 ;;
  esac
  shift
done

# Same rules as parseDesktopNamespace in packages/shared/src/desktopNamespace.ts.
[[ "$NAMESPACE" =~ ^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$ ]] || {
  echo "Invalid namespace \"$NAMESPACE\": use 1-32 lowercase letters, digits, or hyphens." >&2
  exit 1
}
case "$NAMESPACE" in
  alpha|beta|dev|development|nightly|v2)
    echo "Namespace \"$NAMESPACE\" is reserved for an official build; pick another." >&2
    exit 1 ;;
esac
LABEL="$(echo "$NAMESPACE" | awk -F- '{for (i = 1; i <= NF; i++) $i = toupper(substr($i, 1, 1)) substr($i, 2); print}' OFS=' ')"

APP_NAME="T3 Code (${LABEL})"
DEST="/Applications/${APP_NAME}.app"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="${REPO_ROOT}/release/${NAMESPACE}"
NAMESPACE_STATE="${HOME}/.t3-${NAMESPACE}/userdata"
OFFICIAL_DB="${HOME}/.t3/userdata/statev2.sqlite"

# Literal prefix match: pgrep -f would read the parentheses in the app path as a regex group.
app_running() {
  ps -axo command= | awk -v p="${DEST}/Contents/MacOS/" 'index($0, p) == 1 { found = 1 } END { exit !found }'
}

if (( import_data )); then
  [[ -f "$OFFICIAL_DB" ]] || { echo "No official database at $OFFICIAL_DB." >&2; exit 1; }
  if [[ -e "${NAMESPACE_STATE}/statev2.sqlite" ]]; then
    echo "${NAMESPACE_STATE}/statev2.sqlite already exists; not overwriting it." >&2
    echo "Import runs before the first --install. To redo it, quit ${APP_NAME} and move that file aside." >&2
    exit 1
  fi
  if app_running; then
    echo "Quit ${APP_NAME} first." >&2
    exit 1
  fi
  mkdir -p "$NAMESPACE_STATE"
  # .backup reads a consistent snapshot even while the official app is writing.
  sqlite3 "file:${OFFICIAL_DB}?mode=ro" ".backup '${NAMESPACE_STATE}/statev2.sqlite'"
  echo "Copied your threads into ${NAMESPACE_STATE}. The official data was only read."
  exit 0
fi

[[ "$(uname -s)" == "Darwin" && "$(uname -m)" == "arm64" ]] || {
  echo "This builds an Apple silicon (arm64) Mac app; run it on an Apple silicon Mac." >&2
  exit 1
}

if (( build )); then
  [[ -f "${HOME}/.config/vite-plus/env" ]] && . "${HOME}/.config/vite-plus/env"
  [[ -f "${HOME}/.cargo/env" ]] && . "${HOME}/.cargo/env"
  command -v vp >/dev/null || { echo "Install Vite+ first: curl -fsSL https://vite.plus | bash" >&2; exit 1; }
  if ! command -v cargo >/dev/null || ! rustup target list --installed 2>/dev/null | grep -qx aarch64-apple-darwin; then
    echo "The build needs Rust with the aarch64-apple-darwin target:" >&2
    echo "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh" >&2
    exit 1
  fi

  cd "$REPO_ROOT"
  base_version="$(node -p "require('./apps/desktop/package.json').version")"
  version="${base_version}-${NAMESPACE}.$(date +%Y%m%d%H%M)"
  echo "Building ${APP_NAME} ${version}…"
  vp install
  rm -rf "$OUT_DIR"
  T3CODE_DESKTOP_NAMESPACE="$NAMESPACE" vp run dist:desktop:artifact --platform mac --target dmg --arch arm64 \
    --build-version "$version" --output-dir "$OUT_DIR"
  echo "Built: $(ls "$OUT_DIR"/*.dmg)"
fi

if (( install )); then
  dmg="$(ls "$OUT_DIR"/*.dmg 2>/dev/null | head -n 1)"
  [[ -n "$dmg" ]] || { echo "No build in ${OUT_DIR}; run without --install-only first." >&2; exit 1; }

  mount="$(hdiutil attach -nobrowse -readonly -noautoopen "$dmg" 2>/dev/null | awk -F'\t' '/\/Volumes\// {print $NF}')"
  trap 'hdiutil detach -quiet "$mount" || true' EXIT
  src="$(ls -d "$mount"/*.app | head -n 1)"

  if app_running; then
    echo "Quitting ${APP_NAME}…"
    osascript -e "quit app \"${APP_NAME}\"" || true
    for _ in $(seq 1 30); do app_running || break; sleep 1; done
    app_running && { echo "${APP_NAME} is still running; quit it and run this again." >&2; exit 1; }
  fi

  echo "Installing into ${DEST}…"
  rm -rf "$DEST"
  ditto "$src" "$DEST"
  xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

  # The fleet skills (skills/fleet-*) track work with Beads; agents find `bd` on PATH.
  if ! command -v bd >/dev/null; then
    if command -v brew >/dev/null; then
      echo "Installing Beads (bd) for the fleet skills…"
      brew install beads || echo "Couldn't install Beads; fleet projects can use GitHub Issues instead." >&2
    else
      echo "Beads (bd) isn't installed and Homebrew isn't available: see https://github.com/gastownhall/beads." >&2
    fi
  fi

  open "$DEST"
  echo "Done."
fi
