#!/bin/bash
# install.sh — Install claude-monitor with one command
# curl -fsSL https://raw.githubusercontent.com/neddyb/claude-monitor/main/install.sh | bash

set -e

INSTALL_DIR="$HOME/.claude/tools/claude-monitor"
PLIST_PATH="$HOME/Library/LaunchAgents/com.claude.monitor.plist"
REPO_URL="https://github.com/neddyb/claude-monitor.git"
NODE_PATH=$(which node 2>/dev/null || echo "")

echo "┌─────────────────────────────────────┐"
echo "│  claude-monitor — Install           │"
echo "└─────────────────────────────────────┘"
echo

# ─── Prerequisites ────────────────────────────────────────────
if [ -z "$NODE_PATH" ]; then
  echo "❌ Node.js not found. Install it first: https://nodejs.org"
  exit 1
fi

if [ ! -d "$HOME/.claude" ]; then
  echo "❌ ~/.claude not found. Install Claude Code first: https://claude.ai/code"
  exit 1
fi

echo "✓ Node.js: $NODE_PATH"
echo "✓ Claude Code: ~/.claude"
echo

# ─── Download ─────────────────────────────────────────────────
echo "Installing to $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR/logs"

# If running from cloned repo, copy files. Otherwise, download.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$SCRIPT_DIR/monitor.js" ] && [ -f "$SCRIPT_DIR/detector.js" ]; then
  # Running from cloned repo
  cp "$SCRIPT_DIR/detector.js" "$INSTALL_DIR/"
  cp "$SCRIPT_DIR/notifier.js" "$INSTALL_DIR/"
  cp "$SCRIPT_DIR/monitor.js" "$INSTALL_DIR/"
  [ ! -f "$INSTALL_DIR/config.json" ] && cp "$SCRIPT_DIR/config.json" "$INSTALL_DIR/"
  echo "  ✓ Copied from local repo"
else
  # Running via curl — download files
  BASE_URL="https://raw.githubusercontent.com/neddyb/claude-monitor/main"
  for f in detector.js notifier.js monitor.js; do
    curl -fsSL "$BASE_URL/$f" -o "$INSTALL_DIR/$f"
  done
  [ ! -f "$INSTALL_DIR/config.json" ] && curl -fsSL "$BASE_URL/config.json" -o "$INSTALL_DIR/config.json"
  echo "  ✓ Downloaded from GitHub"
fi

echo

# ─── CLI alias ────────────────────────────────────────────────
SHELL_RC=""
if [ -f "$HOME/.zshrc" ]; then
  SHELL_RC="$HOME/.zshrc"
elif [ -f "$HOME/.bashrc" ]; then
  SHELL_RC="$HOME/.bashrc"
fi

if [ -n "$SHELL_RC" ] && ! grep -q "claude-monitor" "$SHELL_RC" 2>/dev/null; then
  echo "alias claude-monitor='node $INSTALL_DIR/monitor.js'" >> "$SHELL_RC"
  echo "  ✓ Added 'claude-monitor' alias to $(basename $SHELL_RC)"
else
  echo "  ℹ Alias already exists or no shell rc found"
fi

echo

# ─── Telegram setup (optional) ────────────────────────────────
# Only ask if running interactively (not piped)
if [ -t 0 ]; then
  echo "Telegram notifications (optional — press Enter to skip):"
  read -rp "  Bot token: " BOT_TOKEN
  read -rp "  Chat ID:   " CHAT_ID

  if [ -n "$BOT_TOKEN" ] && [ -n "$CHAT_ID" ]; then
    cat > "$INSTALL_DIR/config.json" <<EOF
{
  "telegram": {
    "botToken": "$BOT_TOKEN",
    "chatId": "$CHAT_ID"
  },
  "pollIntervalMs": 3000,
  "idleThresholdSec": 30,
  "contextWarningPct": 25,
  "logDir": "logs"
}
EOF
    echo "  ✓ Telegram configured"
    echo "  Sending test message..."
    node "$INSTALL_DIR/monitor.js" test
  else
    echo "  Skipped — macOS notifications only"
  fi
else
  echo "ℹ Non-interactive install — skipping Telegram setup"
  echo "  Edit $INSTALL_DIR/config.json to add Telegram credentials"
fi

echo

# ─── launchd daemon ───────────────────────────────────────────
echo "Setting up background daemon..."

# Unload existing
launchctl bootout "gui/$(id -u)/com.claude.monitor" 2>/dev/null || true

mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.claude.monitor</string>
    <key>ProgramArguments</key>
    <array>
        <string>$NODE_PATH</string>
        <string>$INSTALL_DIR/monitor.js</string>
    </array>
    <key>KeepAlive</key>
    <true/>
    <key>RunAtLoad</key>
    <true/>
    <key>StandardOutPath</key>
    <string>$INSTALL_DIR/logs/daemon.log</string>
    <key>StandardErrorPath</key>
    <string>$INSTALL_DIR/logs/daemon-error.log</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin</string>
    </dict>
</dict>
</plist>
EOF

launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
echo "  ✓ Daemon installed and running"

echo

# ─── Verify ───────────────────────────────────────────────────
if launchctl print "gui/$(id -u)/com.claude.monitor" > /dev/null 2>&1; then
  echo "✅ claude-monitor is active!"
else
  echo "⚠ Daemon may not have started — check: $INSTALL_DIR/logs/daemon-error.log"
fi

echo
echo "Usage:"
echo "  claude-monitor status  — show active Claude sessions"
echo "  claude-monitor logs    — view recent events"
echo "  claude-monitor test    — test notifications"
echo
echo "Restart your shell or run: source $SHELL_RC"
