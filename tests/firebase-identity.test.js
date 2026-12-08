const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const documents = new Map();
let decodedToken;
let verifyArguments;
let transactionQueue = Promise.resolve();

function documentRef(collection, id) {
  return { kind: 'document', path: `${collection}/${id}`, id };
}

const db = {
  collection(name) {
    return {
      doc: (id) => documentRef(name, id),
      where: (field, operator, value) => ({
        limit: () => ({ kind: 'query', collection: name, field, value })
      })
    };
  },
  runTransaction(callback) {
    const run = async () => {
      const pending = [];
      const transaction = {
        async get(ref) {
          if (ref.kind === 'document') {
            const value = documents.get(ref.path);
            return { exists: value !== undefined, data: () => value };
          }
          const prefix = `${ref.collection}/`;
          const docs = [...documents.entries()]
            .filter(([path, value]) => path.startsWith(prefix) && value[ref.field] === ref.value)
            .map(([path, value]) => ({ id: path.slice(prefix.length), data: () => value }));
          return { docs, size: docs.length, empty: docs.length === 0 };
        },
        create(ref, value) { pending.push([ref.path, value]); }
      };
      const result = await callback(transaction);
      for (const [path, value] of pending) {
        if (documents.has(path)) throw new Error('Document already exists');
        documents.set(path, value);
      }
      return result;
    };
    const result = transactionQueue.then(run, run);
    transactionQueue = result.catch(() => {});
    return result;
  }
};

const dbPath = require.resolve('../models/db');
const appPath = require.resolve('firebase-admin/app');
const authPath = require.resolve('firebase-admin/auth');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
require.cache[appPath] = { id: appPath, filename: appPath, loaded: true,
  exports: { getApps: () => [{}], initializeApp: () => {} } };
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true,
  exports: { getAuth: () => ({ verifyIdToken: async (...args) => { verifyArguments = args; return decodedToken; } }) } };

const { resolveFirebaseUser } = require('../utils/firebaseIdentity');

function googleIdentity(overrides = {}) {
  return { uid: 'google-uid', email: 'owner@gmail.com', email_verified: true,
    name: 'Owner', firebase: { sign_in_provider: 'google.com' }, ...overrides };
}

function reset() {
  documents.clear();
  delete process.env.FIRESTORE_COLLECTION_PREFIX;
  delete process.env.LEGACY_FIRESTORE_USER_ID;
  decodedToken = googleIdentity();
}

test('a verified new Google user gets a profile and a stable identity', async () => {
  reset();
  const first = await resolveFirebaseUser('firebase-id-token');
  const second = await resolveFirebaseUser('firebase-id-token');
  assert.deepEqual(verifyArguments, ['firebase-id-token', true]);
  assert.equal(first.userId, second.userId);
  assert.equal(documents.get('auth_identities/google-uid').userId, first.userId);
  const profile = documents.get(`users/${first.userId}`);
  assert.equal(profile.email, 'owner@gmail.com');
  assert.equal(profile.active, true);
  assert.equal(profile.cvLanguage, 'English');
  assert.deepEqual(profile.experiences, []);
  assert.equal('password' in profile, false);
});

test('concurrent first sign-ins resolve to one profile', async () => {
  reset();
  const [first, second] = await Promise.all([resolveFirebaseUser('one'), resolveFirebaseUser('two')]);
  assert.equal(first.userId, second.userId);
  assert.equal([...documents.keys()].filter((key) => key.startsWith('users/')).length, 1);
});

test('the permitted historical Gmail profile is linked without changing its data', async () => {
  reset();
  process.env.LEGACY_FIRESTORE_USER_ID = 'historical-user';
  const profile = { email: 'owner@gmail.com', name: 'Existing', skills: ['JavaScript'], active: true };
  documents.set('users/historical-user', profile);
  const result = await resolveFirebaseUser('token');
  assert.equal(result.userId, 'historical-user');
  assert.deepEqual(documents.get('users/historical-user'), profile);
  assert.equal(documents.get('auth_identities/google-uid').userId, 'historical-user');
});

test('existing profiles cannot be claimed without the configured historical identity', async () => {
  reset();
  documents.set('users/existing', { email: 'owner@gmail.com' });
  await assert.rejects(resolveFirebaseUser('token'), /requires account linking/);
  assert.equal(documents.has('auth_identities/google-uid'), false);
});

test('unverified, non-Google and missing-email identities are rejected', async () => {
  for (const identity of [
    googleIdentity({ email_verified: false }),
    googleIdentity({ firebase: { sign_in_provider: 'password' } }),
    googleIdentity({ email: '' })
  ]) {
    reset();
    decodedToken = identity;
    await assert.rejects(resolveFirebaseUser('token'), /verified Google account/);
    assert.equal(documents.size, 0);
  }
});

test('a conflicting email reservation prevents linking', async () => {
  reset();
  process.env.LEGACY_FIRESTORE_USER_ID = 'historical-user';
  documents.set('users/historical-user', { email: 'owner@gmail.com' });
  const hash = crypto.createHash('sha256').update('owner@gmail.com').digest('hex');
  documents.set(`user_emails/${hash}`, { userId: 'different-user' });
  await assert.rejects(resolveFirebaseUser('token'), /another profile/);
  assert.equal(documents.has('auth_identities/google-uid'), false);
});
