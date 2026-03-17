const fs = require('fs');
const path = require('path');

const logsDir = path.join(__dirname, '..', 'logs');
const authLogFile = path.join(logsDir, 'auth-events.log');

async function logAuthEvent(event, payload = {}) {
  try {
    await fs.promises.mkdir(logsDir, { recursive: true });
    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      event,
      ...payload
    });
    await fs.promises.appendFile(authLogFile, `${line}\n`, 'utf8');
  } catch (error) {
    console.error('[auth.log] failed to write log', error.message);
  }
}

module.exports = { logAuthEvent };
