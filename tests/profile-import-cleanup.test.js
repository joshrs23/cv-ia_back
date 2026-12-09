const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const actualMulter = require('multer');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ia-import-qa-'));
let profile;
let failSave = false;
let cleanupFinished = false;
let cleanupFinishedAtResponse = false;
const unlink = fs.promises.unlink.bind(fs.promises);
fs.promises.unlink = async (...args) => {
  await new Promise((resolve) => setTimeout(resolve, 30));
  await unlink(...args);
  cleanupFinished = true;
};

function stub(moduleName, exports) {
  const filename = require.resolve(moduleName);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

stub('multer', (options) => actualMulter({ ...options, dest: tempDir }));
stub('pdf-parse', async (buffer) => {
  const text = buffer.toString('utf8');
  if (text === 'parse-error') throw new Error('Synthetic parse error');
  return { text };
});
stub('mammoth', { extractRawText: async ({ path: filePath }) => ({ value: fs.readFileSync(filePath, 'utf8') }) });
stub('../middlewares/authenticate', (req, res, next) => { req.user = { userId: 'qa-user' }; next(); });
stub('../models/users', { findById: async () => profile });
stub('../controllers/gpt', { extractProfileFromCvText: async (text) => {
  if (text === 'extraction-error') return { success: false, message: 'Synthetic extraction error' };
  return { success: true, data: { linkedin: '', github: '', phone: '', location: '', about: '',
    skills: ['JavaScript'], languages: [], experiences: [], educations: [], projects: [], awards: [] } };
} });

const { importCvStructured } = require('../controllers/users');
const app = express();
app.use((req, res, next) => {
  res.on('finish', () => { cleanupFinishedAtResponse = cleanupFinished; });
  next();
});
app.post('/api/users/import-cv', importCvStructured);
const server = app.listen(0, '127.0.0.1');

test.before(async () => {
  if (!server.listening) await require('node:events').once(server, 'listening');
});

async function waitForCleanup() {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (!fs.readdirSync(tempDir).length) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.deepEqual(fs.readdirSync(tempDir), [], 'Temporary file remained after the response');
}

async function upload(name, content) {
  const form = new FormData();
  form.append('cv', new Blob([content]), name);
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/users/import-cv`, { method: 'POST', body: form });
  return { status: response.status, data: await response.json() };
}

test.beforeEach(() => {
  failSave = false;
  cleanupFinished = false;
  cleanupFinishedAtResponse = false;
  profile = { skills: ['Existing'], languages: [], experiences: [], educations: [], projects: [], awards: [],
    async save() { if (failSave) throw new Error('Synthetic save error'); } };
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const name of fs.readdirSync(tempDir)) fs.unlinkSync(path.join(tempDir, name));
  fs.rmdirSync(tempDir);
});

test('PDF import merges profile data and removes the temporary file before responding', async () => {
  const result = await upload('sample.pdf', 'synthetic CV');
  assert.equal(result.status, 200);
  assert.equal(result.data.success, true);
  assert.deepEqual(profile.skills, ['Existing', 'JavaScript']);
  assert.equal(cleanupFinishedAtResponse, true);
  await waitForCleanup();
});

test('DOCX import removes the temporary file before responding', async () => {
  const result = await upload('sample.docx', 'synthetic CV');
  assert.equal(result.status, 200);
  assert.equal(cleanupFinishedAtResponse, true);
  await waitForCleanup();
});

test('temporary files are removed after extraction, parsing and save errors', async () => {
  for (const [input, status] of [['extraction-error', 422], ['parse-error', 500]]) {
    const result = await upload('sample.pdf', input);
    assert.equal(result.status, status);
    assert.equal(cleanupFinishedAtResponse, true);
    await waitForCleanup();
    cleanupFinished = false;
    cleanupFinishedAtResponse = false;
  }
  failSave = true;
  const result = await upload('sample.pdf', 'synthetic CV');
  assert.equal(result.status, 500);
  assert.equal(cleanupFinishedAtResponse, true);
  await waitForCleanup();
});
