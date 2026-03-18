#!/usr/bin/env node
// detector.js — Detects all active Claude Code sessions and their states

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const SESSIONS_DIR = path.join(CLAUDE_DIR, 'sessions');
const TODOS_DIR = path.join(CLAUDE_DIR, 'todos');
const HISTORY_FILE = path.join(CLAUDE_DIR, 'history.jsonl');

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readJSON(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function getBranch(cwd) {
  try {
    return execSync('git branch --show-current', { cwd, timeout: 2000, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function getLastPrompt(sessionId) {
  try {
    const lines = fs.readFileSync(HISTORY_FILE, 'utf8').trim().split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const entry = JSON.parse(lines[i]);
        if (entry.sessionId === sessionId && entry.display) {
          const text = entry.display.trim();
          return text.length > 50 ? text.slice(0, 47) + '...' : text;
        }
      } catch { continue; }
    }
  } catch {}
  return '';
}

function getActiveTask(sessionId) {
  if (!fs.existsSync(TODOS_DIR)) return '';
  try {
    const files = fs.readdirSync(TODOS_DIR)
      .filter(f => f.startsWith(sessionId) && f.includes('-agent-') && f.endsWith('.json'))
      .map(f => ({ name: f, mtime: fs.statSync(path.join(TODOS_DIR, f)).mtime }))
      .sort((a, b) => b.mtime - a.mtime);

    if (files.length > 0) {
      const todos = JSON.parse(fs.readFileSync(path.join(TODOS_DIR, files[0].name), 'utf8'));
      const inProgress = todos.find(t => t.status === 'in_progress');
      if (inProgress && inProgress.activeForm) {
        const text = inProgress.activeForm;
        return text.length > 50 ? text.slice(0, 47) + '...' : text;
      }
    }
  } catch {}
  return '';
}

function formatDuration(ms) {
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  if (mins < 60) return `${mins}m ${remSecs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function detectSessions(idleThresholdSec = 30, contextWarningPct = 25) {
  if (!fs.existsSync(SESSIONS_DIR)) return [];

  const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith('.json'));
  const sessions = [];

  for (const file of sessionFiles) {
    const data = readJSON(path.join(SESSIONS_DIR, file));
    if (!data || !data.pid || !data.sessionId) continue;

    const { pid, sessionId, cwd, startedAt } = data;
    const now = Date.now();
    let state, remaining, usedPct;

    if (!isPidAlive(pid)) {
      state = 'finished';
    } else {
      const bridgePath = path.join(os.tmpdir(), `claude-ctx-${sessionId}.json`);
      const bridge = readJSON(bridgePath);

      if (bridge) {
        remaining = bridge.remaining_percentage;
        usedPct = bridge.used_pct;
        const bridgeAge = Math.floor(now / 1000) - (bridge.timestamp || 0);

        if (remaining != null && remaining <= contextWarningPct) {
          state = 'context_low';
        } else if (bridgeAge > idleThresholdSec && (remaining == null || remaining > contextWarningPct)) {
          state = 'idle';
        } else {
          state = 'working';
        }
      } else {
        state = 'working';
      }
    }

    const branch = getBranch(cwd || '.');
    const task = getActiveTask(sessionId);
    const prompt = task || getLastPrompt(sessionId);
    const label = branch ? `[${branch}] ${prompt}` : prompt || sessionId.slice(0, 8);
    const duration = formatDuration(now - (startedAt || now));

    sessions.push({ sessionId, pid, cwd, state, label, duration, startedAt, remaining, usedPct });
  }

  return sessions;
}

module.exports = { detectSessions, formatDuration };

if (require.main === module) {
  const sessions = detectSessions();
  if (sessions.length === 0) {
    console.log('No active Claude sessions found.');
  } else {
    for (const s of sessions) {
      const icon = { working: '🔄', idle: '⏳', context_low: '🧠', finished: '✅' }[s.state] || '❓';
      const ctx = s.remaining != null ? ` | ctx: ${Math.round(s.remaining)}%` : '';
      console.log(`  ${icon} ${s.label}  (${s.duration}${ctx})`);
    }
  }
}
