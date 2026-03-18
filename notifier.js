#!/usr/bin/env node
// notifier.js — macOS desktop + Telegram notifications

const { execSync } = require('child_process');
const https = require('https');

const lastNotified = new Map();
const DEDUP_INTERVAL_MS = 60_000;

const TEMPLATES = {
  finished:    { emoji: '✅', title: 'Job finished',      fmt: (e) => `⏱ Duration: ${e.duration}` },
  idle:        { emoji: '⏳', title: 'Waiting for input',  fmt: () => '💡 Claude is idle' },
  context_low: { emoji: '🧠', title: 'Context low',       fmt: (e) => `⚠️ ${Math.round(e.remaining || 0)}% remaining` },
  started:     { emoji: '🚀', title: 'Session started',    fmt: () => '' },
};

function shouldNotify(sessionId, type) {
  const key = `${sessionId}:${type}`;
  const last = lastNotified.get(key);
  if (last && Date.now() - last < DEDUP_INTERVAL_MS) return false;
  lastNotified.set(key, Date.now());
  return true;
}

function notifyMacOS(event) {
  const tmpl = TEMPLATES[event.type];
  if (!tmpl) return;

  const subtitle = (event.label || '').replace(/"/g, '\\"');
  const detail = tmpl.fmt(event).replace(/"/g, '\\"');
  const title = `${tmpl.emoji} ${tmpl.title}`;

  try {
    execSync(
      `osascript -e 'display notification "${detail}" with title "${title}" subtitle "${subtitle}"'`,
      { timeout: 3000 }
    );
  } catch {}
}

function notifyTelegram(event, config) {
  if (!config || !config.botToken || !config.chatId) return;

  const tmpl = TEMPLATES[event.type];
  if (!tmpl) return;

  const lines = [
    `${tmpl.emoji} *${tmpl.title}*`,
    event.label || '',
    tmpl.fmt(event),
  ].filter(Boolean);

  const text = lines.join('\n');
  const body = JSON.stringify({ chat_id: config.chatId, text, parse_mode: 'Markdown' });

  const req = https.request({
    hostname: 'api.telegram.org',
    path: `/bot${config.botToken}/sendMessage`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
  });

  req.on('error', () => {});
  req.write(body);
  req.end();
}

function notify(event, telegramConfig) {
  if (!shouldNotify(event.sessionId || event.session, event.type)) return;
  notifyMacOS(event);
  notifyTelegram(event, telegramConfig);
}

function sendTestNotification(telegramConfig) {
  const event = { type: 'finished', label: '[test] Claude Monitor test notification', duration: '0s', sessionId: 'test' };
  lastNotified.delete('test:finished');
  notifyMacOS(event);

  if (telegramConfig && telegramConfig.botToken && telegramConfig.chatId) {
    notifyTelegram(event, telegramConfig);
    console.log('Test notification sent to macOS + Telegram.');
  } else {
    console.log('Test notification sent to macOS only (Telegram not configured).');
  }
}

module.exports = { notify, sendTestNotification };
