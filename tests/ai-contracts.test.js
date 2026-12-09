const test = require('node:test');
const assert = require('node:assert/strict');

process.env.MIN_JOB_DESCRIPTION_LENGTH = '400';
process.env.MIN_PROFILE_COMPLETION_PERCENT = '50';

let responses = [];
let calls = [];
let events = [];
const fakeOpenAI = {
  Configuration: class {},
  OpenAIApi: class {
    async createChatCompletion(request) {
      calls.push(structuredClone(request));
      if (!responses.length) throw new Error('No mocked AI response');
      return { data: { choices: [{ message: { content: responses.shift() } }] } };
    }
  }
};

function stub(moduleName, exports) {
  const filename = require.resolve(moduleName);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

stub('openai', fakeOpenAI);
stub('../models/users', { findById: () => ({ select: async () => ({ cvLanguage: 'English' }) }) });
stub('../middlewares/authenticate', (req, res, next) => next());
stub('../utils/profileCompletion', { calculateProfileCompletion: () => ({ percent: 100, missing: [] }) });
stub('../utils/contractLogger', { logContractEvent: async (event) => events.push(event) });

const gpt = require('../controllers/gpt');
const { validateGenerationResult } = require('../utils/generationResult');
const { validateProfileImportResult } = require('../utils/profileImportResult');

function generationFixture() {
  return {
    schemaVersion: '1.0',
    resume: {
      personalInformation: { name: 'QA Candidate', email: 'qa@example.invalid', phone: '555', location: 'Montréal', linkedin: '', github: '' },
      professionalHeadline: 'Software Developer', summary: 'Creates software.',
      skills: { Languages: ['JavaScript'] }, professionalExperience: [], additionalExperience: [],
      education: [], awards: [], languages: [], projects: []
    },
    coverLetter: { date: '2026-01-01', recipient: 'Hiring Manager', body: ['Bonjour, équipe.'], closing: 'Sincerely' }
  };
}

function importFixture() {
  return { schemaVersion: '1.0', linkedin: '', github: '', phone: '', location: '', about: '',
    skills: [], languages: [], experiences: [], educations: [], projects: [], awards: [] };
}

function reset(items) {
  responses = items;
  calls = [];
  events = [];
}

async function generate() {
  const request = { user: { userId: 'qa-user' }, body: { jobDescription: 'Example job '.repeat(50), outputLanguage: 'French' } };
  let status = 200;
  let body;
  const response = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
  const originalError = console.error;
  console.error = () => {};
  try { await gpt.generate[1](request, response); } finally { console.error = originalError; }
  return { status, body };
}

test('valid generation satisfies the existing schema and preserves characters', async () => {
  const valid = generationFixture();
  reset([JSON.stringify(valid)]);
  const result = await generate();
  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.deepEqual(result.body.resume, valid.resume);
  assert.deepEqual(result.body.coverLetter, valid.coverLetter);
  assert.equal(validateGenerationResult(result.body).valid, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'gpt-4o');
  assert.match(calls[0].messages[0].content, /French/);
});

test('invalid JSON is retried once with the parsing error', async () => {
  reset(['{invalid', JSON.stringify(generationFixture())]);
  const result = await generate();
  assert.equal(result.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[2].content, /JSON parse error/);
  assert.deepEqual(events, ['parse_fail', 'success']);
});

test('schema-invalid generation is retried with validation feedback', async () => {
  const invalid = generationFixture();
  invalid.coverLetter.body = [];
  reset([JSON.stringify(invalid), JSON.stringify(generationFixture())]);
  const result = await generate();
  assert.equal(result.status, 200);
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[2].content, /coverLetter\/body/);
  assert.deepEqual(events, ['validation_fail', 'success']);
});

test('generation fails after two invalid responses', async () => {
  reset(['invalid', 'invalid again']);
  const result = await generate();
  assert.equal(result.status, 500);
  assert.equal(result.body.success, false);
  assert.equal(calls.length, 2);
  assert.ok(events.includes('final_fail'));
});

test('generation rejects repeated schema violations, including an invalid version', async () => {
  const invalid = generationFixture();
  invalid.schemaVersion = '2.0';
  reset([JSON.stringify(invalid), JSON.stringify(invalid)]);
  const result = await generate();
  assert.equal(result.status, 500);
  assert.equal(result.body.success, false);
  assert.equal(calls.length, 2);
  assert.ok(result.body.errors.some((error) => error.includes('schemaVersion')));
});

test('a short job description is rejected before calling OpenAI', async () => {
  reset([]);
  let status = 200;
  let body;
  const response = { status(value) { status = value; return this; }, json(value) { body = value; return this; } };
  await gpt.generate[1]({ user: { userId: 'qa-user' }, body: { jobDescription: 'Short' } }, response);
  assert.equal(status, 400);
  assert.equal(body.code, 'JOB_DESCRIPTION_TOO_SHORT');
  assert.equal(calls.length, 0);
});

test('profile import retries invalid JSON and validates the existing schema', async () => {
  const valid = importFixture();
  reset(['invalid', JSON.stringify(valid)]);
  const result = await gpt.extractProfileFromCvText('Synthetic CV text');
  assert.equal(result.success, true);
  assert.deepEqual(result.data, valid);
  assert.equal(validateProfileImportResult(result.data).valid, true);
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[2].content, /invalid JSON/);
});

test('profile import rejects two schema-invalid responses', async () => {
  const invalid = importFixture();
  delete invalid.skills;
  reset([JSON.stringify(invalid), JSON.stringify(invalid)]);
  const result = await gpt.extractProfileFromCvText('Synthetic CV text');
  assert.equal(result.success, false);
  assert.equal(calls.length, 2);
  assert.ok(result.errors.length);
});

test('profile import retries a schema violation with validation feedback', async () => {
  const invalid = importFixture();
  delete invalid.skills;
  reset([JSON.stringify(invalid), JSON.stringify(importFixture())]);
  const result = await gpt.extractProfileFromCvText('Synthetic CV text');
  assert.equal(result.success, true);
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[2].content, /skills/);
});
