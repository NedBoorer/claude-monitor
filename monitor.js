#!/usr/bin/env node
// monitor.js — Claude Code session monitor daemon + CLI

const fs = require('fs');
const path = require('path');
const { detectSessions, formatDuration } = require('./detector');
const { notify, sendTestNotification } = require('./notifier');

const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {
    return { pollIntervalMs: 3000, idleThresholdSec: 30, contextWarningPct: 25, logDir: 'logs' };
  }
}

function stateIcon(state) {
  return { working: '🔄', idle: '⏳', context_low: '🧠', finished: '✅' }[state] || '❓';
}

function showStatus(config) {
  const sessions = detectSessions(config.idleThresholdSec, config.contextWarningPct);
  if (sessions.length === 0) { console.log('No Claude sessions found.'); return; }

  console.log(`\n  Claude Sessions (${sessions.length})\n`);
  for (const s of sessions) {
    const ctx = s.remaining != null ? ` | ctx: ${Math.round(s.remaining)}%` : '';
    console.log(`  ${stateIcon(s.state)}  ${s.state.padEnd(12)} ${s.label}`);
    console.log(`     pid: ${s.pid} | ${s.duration}${ctx}`);
    if (s.cwd) console.log(`     cwd: ${s.cwd}`);
    console.log();
  }
}

function showLogs(config) {
  const logDir = path.resolve(__dirname, config.logDir || 'logs');
  if (!fs.existsSync(logDir)) { console.log('No logs yet.'); return; }

  const files = fs.readdirSync(logDir)
    .filter(f => f.endsWith('.jsonl') && !f.startsWith('daemon'))
    .sort().slice(-3);

  if (files.length === 0) { console.log('No log entries yet.'); return; }

  for (const file of files) {
    const lines = fs.readFileSync(path.join(logDir, file), 'utf8').trim().split('\n').slice(-20);
    for (const line of lines) {
      try {
        const e = JSON.parse(line);
        const time = new Date(e.ts).toLocaleTimeString();
        const dur = e.duration ? ` (${e.duration})` : '';
        console.log(`  ${time}  ${stateIcon(e.state)}  ${e.label}${dur}`);
      } catch { continue; }
    }
  }
}

function runDaemon(config) {
  const logDir = path.resolve(__dirname, config.logDir || 'logs');
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });

  const previousStates = new Map();
  let running = true;

  function appendLog(entry) {
    const date = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(path.join(logDir, `${date}.jsonl`), JSON.stringify(entry) + '\n');
  }

  function tick() {
    if (!running) return;
    try {
      const sessions = detectSessions(config.idleThresholdSec, config.contextWarningPct);
      const currentIds = new Set();

      for (const s of sessions) {
        currentIds.add(s.sessionId);
        const prev = previousStates.get(s.sessionId);

        if (!prev) {
          appendLog({ ts: new Date().toISOString(), session: s.sessionId, label: s.label, state: s.state });
          if (s.state !== 'working') {
            notify({ type: s.state, label: s.label, sessionId: s.sessionId, duration: s.duration, remaining: s.remaining }, config.telegram);
          }
        } else if (prev.state !== s.state) {
          appendLog({ ts: new Date().toISOString(), session: s.sessionId, label: s.label, state: s.state, prevState: prev.state, duration: s.duration });
          notify({ type: s.state, label: s.label, sessionId: s.sessionId, duration: s.duration, remaining: s.remaining }, config.telegram);
        }

        previousStates.set(s.sessionId, { state: s.state, label: s.label });
      }

      for (const [id, prev] of previousStates) {
        if (!currentIds.has(id)) {
          appendLog({ ts: new Date().toISOString(), session: id, label: prev.label, state: 'cleaned_up' });
          previousStates.delete(id);
        }
      }
    } catch (err) {
      console.error(`[monitor] ${err.message}`);
    }
  }

  console.log(`Claude Monitor started (poll: ${config.pollIntervalMs}ms)`);
  tick();
  const interval = setInterval(tick, config.pollIntervalMs);

  function shutdown() {
    running = false;
    clearInterval(interval);
    console.log('\nClaude Monitor stopped.');
    process.exit(0);
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

const config = loadConfig();
switch (process.argv[2]) {
  case 'status': showStatus(config); break;
  case 'test':   sendTestNotification(config.telegram); break;
  case 'logs':   showLogs(config); break;
  default:       runDaemon(config); break;
}
