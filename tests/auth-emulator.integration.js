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
    const otherId = (await otherProfile.json()).user._id;
    assert.notEqual(otherId, legacyId);
    assert.equal((await request(`/api/entries/${entryId}`, otherToken)).status, 403);

    const batch = db.batch();
    for (let index = 0; index < 112; index++) {
      const id = (index + 1).toString(16).padStart(24, '0');
      const time = new Date(1700000000000 - (index < 3 ? 0 : index * 1000));
      batch.create(db.collection('qa_entries').doc(id), {
        userId: legacyId, company: index === 110 ? 'Needle Company' : 'Example', position: 'Engineer',
        jobDescription: 'Example', resume: { summary: `CV ${index}` }, coverLetter: { body: ['Letter'] },
        cvLanguage: index === 111 ? 'French' : 'English', createdAt: time,
        historySortAt: time, historyCreatedAtMissing: false
      });
    }
    batch.create(db.collection('qa_entries').doc('ffffffffffffffffffffffff'), {
      userId: otherId, company: 'Other User', position: 'Engineer', jobDescription: 'Example',
      resume: {}, coverLetter: {}, historySortAt: new Date(), historyCreatedAtMissing: false
    });
    await batch.commit();

    let cursor = null;
    const ids = [];
    do {
      const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
      const pageResponse = await request(`/api/entries/list?limit=10${suffix}`, ownerToken);
      assert.equal(pageResponse.status, 200);
      const page = await pageResponse.json();
      assert.ok(page.entries.length <= 10);
      for (const entry of page.entries) {
        assert.equal(String(entry.userId), legacyId);
        assert.equal('historySortAt' in entry, false);
        ids.push(entry._id);
      }
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(ids.length, 113);
    assert.equal(new Set(ids).size, 113);
    assert.equal(ids[ids.length - 1], entryId);

    const searchResponse = await request('/api/entries/list?limit=10&search=needle', ownerToken);
    const searchPage = await searchResponse.json();
    assert.equal(searchPage.entries.length, 1);
    assert.equal(searchPage.entries[0].company, 'Needle Company');
    const languageResponse = await request('/api/entries/list?limit=10&search=french', ownerToken);
    assert.equal((await languageResponse.json()).entries[0].cvLanguage, 'French');
    assert.equal((await request('/api/entries/list?limit=0', ownerToken)).status, 400);
    assert.equal((await request('/api/entries/list?limit=10&cursor=invalid', ownerToken)).status, 400);

    const firstPage = await (await request('/api/entries/list?limit=10', ownerToken)).json();
    assert.equal((await request(`/api/entries/list?limit=10&cursor=${encodeURIComponent(firstPage.nextCursor)}`, otherToken)).status, 400);
    assert.equal((await request(`/api/entries/list?limit=10&search=needle&cursor=${encodeURIComponent(firstPage.nextCursor)}`, ownerToken)).status, 400);
    await db.collection('qa_entries').doc(firstPage.entries[9]._id).delete();
    const afterDeletion = await request(`/api/entries/list?limit=10&cursor=${encodeURIComponent(firstPage.nextCursor)}`, ownerToken);
    assert.equal(afterDeletion.status, 200);
    const followingPage = await afterDeletion.json();
    assert.equal(followingPage.entries.length, 10);
    assert.ok(followingPage.entries.every((entry) => !firstPage.entries.some((first) => first._id === entry._id)));

    const created = await request('/api/entries/add', ownerToken, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'New', position: 'Engineer', jobDescription: 'Example', resume: {}, coverLetter: {} })
    });
    assert.equal(created.status, 200);
    const newEntry = (await created.json()).entry;
    const stored = (await db.collection('qa_entries').doc(newEntry._id).get()).data();
    assert.ok(stored.historySortAt);
    assert.equal(stored.historyCreatedAtMissing, false);
    const resume = { personalInformation: { name: 'QA Candidate', email: 'qa@example.invalid', phone: '555', location: 'Montréal', linkedin: '', github: '' },
      professionalHeadline: 'Software Developer', summary: 'Experiencia con acentos y ñ.', skills: { Languages: ['JavaScript'] },
      professionalExperience: [], additionalExperience: [], education: [], awards: [], languages: [], projects: [] };
    const coverLetter = { date: '2026-01-01', recipient: 'Équipe', body: ['Bonjour, señor.'], closing: 'Merci' };
    const updated = await request('/api/entries/update', ownerToken, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: newEntry._id, resume, coverLetter })
    });
    assert.equal(updated.status, 200);
    const retrieved = await (await request(`/api/entries/${newEntry._id}`, ownerToken)).json();
    assert.deepEqual(retrieved.entry.resume, resume);
    assert.deepEqual(retrieved.entry.coverLetter, coverLetter);
    const rejected = await request('/api/entries/update', ownerToken, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: newEntry._id, resume, coverLetter: { ...coverLetter, body: [] } })
    });
    assert.equal(rejected.status, 400);
    const unchanged = await (await request(`/api/entries/${newEntry._id}`, ownerToken)).json();
    assert.deepEqual(unchanged.entry.resume, resume);
    assert.deepEqual(unchanged.entry.coverLetter, coverLetter);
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
  const { backfill } = require('../scripts/backfill-history-order');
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
    await db.collection('entries').doc('new-unprepared').create({ userId: 'another-owner', createdAt: new Date('2024-01-01T00:00:00Z') });
    const counts = await backfill(db);
    assert.deepEqual(counts, { prepared: 1, existing: 1, failed: 0 });
    const updated = (await db.collection('entries').doc('new-unprepared').get()).data();
    assert.equal(updated.historyCreatedAtMissing, false);
    assert.equal(updated.historySortAt.toMillis(), updated.createdAt.toMillis());
  } finally {
    await db.terminate();
  }
});
