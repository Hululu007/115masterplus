#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" && -x /opt/homebrew/bin/node ]]; then
  NODE_BIN="/opt/homebrew/bin/node"
fi
if [[ -z "$NODE_BIN" && -x /usr/local/bin/node ]]; then
  NODE_BIN="/usr/local/bin/node"
fi
if [[ -z "$NODE_BIN" ]]; then
  echo "[mcp-115] 未找到 node，请先安装 Node.js 20+"
  exit 1
fi

HANDLER_JS="$SCRIPT_DIR/protocol-handler.mjs"
APP_DIR="$HOME/Applications/MCP115Launcher.app"
mkdir -p "$HOME/Applications"
rm -rf "$APP_DIR"

TMP_SCPT="$(mktemp /tmp/mcp115-launcher.XXXXXX.applescript)"
trap 'rm -f "$TMP_SCPT"' EXIT

cat > "$TMP_SCPT" <<EOF
on open location this_URL
  do shell script quoted form of "$NODE_BIN" & " " & quoted form of "$HANDLER_JS" & " " & quoted form of this_URL & " >/dev/null 2>&1 &"
end open location
EOF

osacompile -o "$APP_DIR" "$TMP_SCPT"

PLIST="$APP_DIR/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.115master.mcp115.launcher" "$PLIST" 2>/dev/null || \
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.115master.mcp115.launcher" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$PLIST" 2>/dev/null || \
  /usr/libexec/PlistBuddy -c "Set :LSUIElement true" "$PLIST"
/usr/libexec/PlistBuddy -c "Delete :CFBundleURLTypes" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLName string MCP115 Bridge" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string mcp115" "$PLIST"

LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
if [[ -x "$LSREGISTER" ]]; then
  "$LSREGISTER" -f "$APP_DIR"
fi

echo "[mcp-115] 已注册 mcp115:// 协议 -> $APP_DIR"
echo "[mcp-115] 现在可在 115master 设置中点击「一键拉起本地 MCP」。"
