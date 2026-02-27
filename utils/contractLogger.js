const fs = require('fs/promises');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'ai-contract-metrics.md');

async function ensureLogFile() {
  await fs.mkdir(LOG_DIR, { recursive: true });

  try {
    await fs.access(LOG_FILE);
  } catch {
    const header = [
      '# AI Contract Metrics',
      '',
      'Structured generation contract validation events.',
      '',
      '---',
      ''
    ].join('\n');
    await fs.writeFile(LOG_FILE, header, 'utf8');
  }
}

function sanitizeInline(value, maxLength = 600) {
  const raw = String(value || '');
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

async function logContractEvent(event, payload = {}) {
  try {
    await ensureLogFile();

    const timestamp = new Date().toISOString();
    const lines = [
      `## ${timestamp} - ${sanitizeInline(event, 80)}`,
      '',
      `- userId: \`${sanitizeInline(payload.userId || 'unknown', 120)}\``,
      `- attempt: \`${sanitizeInline(payload.attempt || '-', 20)}\``,
      `- maxAttempts: \`${sanitizeInline(payload.maxAttempts || '-', 20)}\``,
      `- schemaVersion: \`${sanitizeInline(payload.schemaVersion || '-', 20)}\``,
      `- message: ${sanitizeInline(payload.message || '-', 500)}`,
      ''
    ];

    if (Array.isArray(payload.errors) && payload.errors.length) {
      lines.push('- errors:');
      payload.errors.slice(0, 20).forEach((error) => {
        lines.push(`  - ${sanitizeInline(error, 500)}`);
      });
      lines.push('');
    }

    const preview = sanitizeInline(payload.preview || '', 700);
    if (preview) {
      lines.push(`- preview: \`${preview}\``);
      lines.push('');
    }

    lines.push('---', '');
    await fs.appendFile(LOG_FILE, `${lines.join('\n')}`, 'utf8');
  } catch (error) {
    // Logging must never break resume generation flow.
    console.error('[gpt.generate] Contract logger failed', error.message);
  }
}

module.exports = {
  LOG_FILE,
  logContractEvent
};
