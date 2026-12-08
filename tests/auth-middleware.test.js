const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const usersPath = require.resolve('../models/users');
const identityPath = require.resolve('../utils/firebaseIdentity');
const controllerPath = require.resolve('../controllers/users');
const gptPath = require.resolve('../controllers/gpt');

let verification;
let currentUser;
require.cache[usersPath] = { id: usersPath, filename: usersPath, loaded: true, exports: {
  findById: () => ({ select: async () => currentUser })
} };
require.cache[identityPath] = { id: identityPath, filename: identityPath, loaded: true, exports: {
  resolveFirebaseUser: async (token) => verification(token)
} };

const authenticate = require('../middlewares/authenticate');

async function authenticateRequest(header) {
  let result;
  const request = { header: () => header };
  const response = {
    status(code) { result = { status: code }; return this; },
    json(body) { result.body = body; return this; }
  };
  await authenticate(request, response, () => { result = { status: 200, user: request.user }; });
  return result;
}

test('verified Firebase identity can access an active profile', async () => {
  verification = async (token) => {
    assert.equal(token, 'firebase-token');
    return { userId: 'profile-id', type: 'access' };
  };
  currentUser = { active: true };
  const result = await authenticateRequest('Bearer firebase-token');
  assert.equal(result.status, 200);
  assert.equal(result.user.userId, 'profile-id');
});

test('missing or malformed authorization is rejected', async () => {
  assert.equal((await authenticateRequest(undefined)).status, 401);
  assert.equal((await authenticateRequest('firebase-token')).status, 401);
});

test('invalid, expired or revoked tokens are rejected', async () => {
  verification = async () => { throw new Error('Invalid Firebase token'); };
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await authenticateRequest('Bearer invalid')).status, 401);
  } finally {
    console.error = originalError;
  }
});

test('missing and inactive profiles are rejected', async () => {
  verification = async () => ({ userId: 'profile-id', type: 'access' });
  currentUser = null;
  assert.equal((await authenticateRequest('Bearer token')).status, 401);
  currentUser = { active: false };
  assert.equal((await authenticateRequest('Bearer token')).status, 401);
});

test('legacy password and refresh endpoints are no longer registered', async () => {
  const handler = (req, res) => res.json({ success: true });
  require.cache[controllerPath] = { id: controllerPath, filename: controllerPath, loaded: true,
    exports: { getProfile: handler, updateProfile: handler, importLinkedIn: handler, uploadPdf: handler, importCvStructured: handler } };
  require.cache[gptPath] = { id: gptPath, filename: gptPath, loaded: true, exports: { generate: handler } };
  const app = express();
  app.use('/api/users', require('../routes/users'));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/users`;
    for (const path of ['/register', '/login', '/refresh', '/logout', '/logout-all']) {
      const response = await fetch(`${base}${path}`, { method: 'POST' });
      assert.equal(response.status, 404, path);
    }
    assert.equal((await fetch(`${base}/me`)).status, 200);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
