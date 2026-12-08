const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const http = require('node:http');
const { Firestore } = require('@google-cloud/firestore');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const projectId = 'demo-cv-ia';
const legacyId = '6852efa8fa0450519bc244cd';
const entryId = '123456789012345678901234';

async function googleSignIn(email, subject) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const googleToken = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    iss: 'https://accounts.google.com', aud: 'test', sub: subject,
    email, email_verified: true, name: 'QA User', iat: now, exp: now + 3600
  })}.`;
  const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestUri: 'http://localhost', postBody: `id_token=${encodeURIComponent(googleToken)}&providerId=google.com`, returnSecureToken: true })
  });
  assert.equal(response.status, 200);
  return response.json();
}

test('Google authentication links the historical profile and isolates CVs', async () => {
  assert.equal(process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT, projectId);
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):/);
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):/);

  const db = new Firestore({ projectId });
  const adminApp = initializeApp({ projectId }, 'auth-qa');
  const portServer = http.createServer();
  portServer.listen(0, '127.0.0.1');
  await once(portServer, 'listening');
  const port = portServer.address().port;
  await new Promise((resolve) => portServer.close(resolve));

  await db.collection('qa_users').doc(legacyId).create({ email: 'owner-test@gmail.com', name: 'Owner', active: true });
  await db.collection('qa_entries').doc(entryId).create({
    userId: legacyId, company: 'Example', position: 'Engineer', jobDescription: 'Example',
    resume: { summary: 'Original CV' }, coverLetter: { body: ['Original letter'] },
    historySortAt: new Date(0), historyCreatedAtMissing: true
  });

  const child = spawn(process.execPath, ['connection.js'], {
    cwd: require('node:path').join(__dirname, '..'),
    env: { ...process.env, GOOGLE_CLOUD_PROJECT: projectId, FIRESTORE_COLLECTION_PREFIX: 'qa_',
      LEGACY_FIRESTORE_USER_ID: legacyId, PORT: String(port), OPENAI_API_KEY: 'test-key' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const base = `http://127.0.0.1:${port}`;
  const request = (path, token, options = {}) => fetch(`${base}${path}`, {
    ...options, headers: { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error(`Backend exited: ${output}`);
      try { if ((await request('/health')).ok) { ready = true; break; } } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `Backend did not start: ${output}`);
    const owner = await googleSignIn('owner-test@gmail.com', 'owner-subject');
    const ownerToken = owner.idToken;
    const ownerResponse = await request('/api/users/me', ownerToken);
    assert.equal(ownerResponse.status, 200);
    assert.equal((await ownerResponse.json()).user._id, legacyId);
    const repeatResponse = await request('/api/users/me', ownerToken);
    assert.equal((await repeatResponse.json()).user._id, legacyId);
    const history = await request('/api/entries/list', ownerToken);
    const entries = (await history.json()).entries;
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0].resume, { summary: 'Original CV' });
    assert.deepEqual(entries[0].coverLetter, { body: ['Original letter'] });
    assert.equal('historySortAt' in entries[0], false);
    assert.equal('historyCreatedAtMissing' in entries[0], false);

    const other = await googleSignIn('other-test@gmail.com', 'other-subject');
    const otherToken = other.idToken;
    const otherProfile = await request('/api/users/me', otherToken);
    assert.notEqual((await otherProfile.json()).user._id, legacyId);
    assert.equal((await request(`/api/entries/${entryId}`, otherToken)).status, 403);
    assert.equal((await request('/api/users/me', 'invalid')).status, 401);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const expired = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
      iss: `https://securetoken.google.com/${projectId}`, aud: projectId, sub: owner.localId,
      iat: now - 120, auth_time: now - 120, exp: now - 60,
      email: 'owner-test@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' }
    })}.`;
    assert.equal((await request('/api/users/me', expired)).status, 401);
    await getAuth(adminApp).updateUser(other.localId, { disabled: true });
    assert.equal((await request('/api/users/me', otherToken)).status, 401);
    assert.equal((await request('/api/users/login', null, { method: 'POST' })).status, 404);
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    await db.terminate();
    await deleteApp(adminApp);
  }
});

test('historical sorting metadata is repeatable and preserves entry data', async () => {
  assert.equal(process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT, projectId);
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(127\.0\.0\.1|localhost):/);
  const { prepareEntry } = require('../scripts/prepare-history-order');
  const db = new Firestore({ projectId });
  const ref = db.collection('entries').doc('historical-test');
  try {
    const original = { userId: 'owner', resume: { summary: 'Original CV' }, coverLetter: { body: ['Original letter'] } };
    await ref.create(original);
    assert.equal(await prepareEntry(db, ref.id, 'owner'), 'prepared');
    assert.equal(await prepareEntry(db, ref.id, 'owner'), 'existing');
    const data = (await ref.get()).data();
    assert.deepEqual(data.resume, original.resume);
    assert.deepEqual(data.coverLetter, original.coverLetter);
    assert.equal(data.createdAt, undefined);
    assert.equal(data.historyCreatedAtMissing, true);
    assert.equal(data.historySortAt.toMillis(), 0);
    await assert.rejects(prepareEntry(db, ref.id, 'other'), /another user/);
  } finally {
    await db.terminate();
  }
});
