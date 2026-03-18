# claude-monitor

Track all your Claude Code sessions. Get desktop + Telegram notifications when jobs finish, go idle, or run low on context.

![status](https://img.shields.io/badge/platform-macOS-blue) ![node](https://img.shields.io/badge/node-%3E%3D18-green)

## One-line install

```bash
curl -fsSL https://raw.githubusercontent.com/neddyb/claude-monitor/main/install.sh | bash
```

Or clone and install manually:

```bash
git clone https://github.com/neddyb/claude-monitor.git
cd claude-monitor
./install.sh
```

## What it does

Polls your Claude Code sessions every 3 seconds and detects state changes:

| State | Icon | Meaning |
|-------|------|---------|
| **working** | `🔄` | Claude is actively processing |
| **idle** | `⏳` | No activity for 30s — waiting for your input |
| **context_low** | `🧠` | Context window is running low (<25% remaining) |
| **finished** | `✅` | Session process has exited |

When a state change occurs, you get:
- **macOS notification** (always)
- **Telegram message** (if configured)

## Commands

```bash
# Show all active sessions and their states
claude-monitor status

# Run the daemon in foreground (useful for debugging)
claude-monitor

# Test notifications (macOS + Telegram)
claude-monitor test

# View recent log entries
claude-monitor logs
```

## Session detection

The monitor reads:

| Source | Path | Data |
|--------|------|------|
| Sessions | `~/.claude/sessions/*.json` | PID, session ID, working directory, start time |
| Context bridge | `/tmp/claude-ctx-{sessionId}.json` | Context %, last activity timestamp |
| History | `~/.claude/history.jsonl` | Last user prompt per session |
| Tasks | `~/.claude/todos/{sessionId}-agent-*.json` | Active task label |
| Git | Session's `cwd` | Current branch name |

Sessions are labeled like: `[branch-name] last prompt or active task`

## Telegram setup

1. Message [@BotFather](https://t.me/BotFather) on Telegram → `/newbot` → get your bot token
2. Message your new bot, then visit `https://api.telegram.org/bot<TOKEN>/getUpdates` to find your chat ID
3. Run install and enter credentials when prompted, or edit `~/.claude/tools/claude-monitor/config.json`:

```json
{
  "telegram": {
    "botToken": "123456:ABC-xyz...",
    "chatId": "987654321"
  }
}
```

## Configuration

Edit `~/.claude/tools/claude-monitor/config.json`:

| Key | Default | Description |
|-----|---------|-------------|
| `pollIntervalMs` | `3000` | How often to check sessions (ms) |
| `idleThresholdSec` | `30` | Seconds without activity before "idle" state |
| `contextWarningPct` | `25` | Remaining context % that triggers "context_low" |
| `logDir` | `"logs"` | Log directory (relative to install dir) |

## How it works

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  detector.js │────▶│  monitor.js  │────▶│  notifier.js │
│              │     │  (poll loop) │     │              │
│ Read sessions│     │ Track state  │     │ macOS notif  │
│ Read bridge  │     │ Detect changes│    │ Telegram msg │
│ Read history │     │ Write logs   │     │              │
│ Read todos   │     │              │     │              │
│ Check PIDs   │     │              │     │              │
└──────────────┘     └──────────────┘     └──────────────┘
```

The monitor runs as a macOS launchd daemon (`com.claude.monitor`) that starts on login and stays alive. Logs are written to `~/.claude/tools/claude-monitor/logs/{date}.jsonl`.

## Uninstall

```bash
launchctl bootout gui/$(id -u)/com.claude.monitor
rm ~/Library/LaunchAgents/com.claude.monitor.plist
rm -rf ~/.claude/tools/claude-monitor
```

## Requirements

- macOS (uses `osascript` for notifications, `launchd` for daemon)
- Node.js >= 18
- Claude Code (reads session data from `~/.claude/`)

## License

MIT
