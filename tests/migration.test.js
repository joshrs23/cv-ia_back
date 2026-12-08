const test = require('node:test');
const assert = require('node:assert/strict');
const { Timestamp } = require('@google-cloud/firestore');
const { firestoreValue, importEntry } = require('../scripts/import-historical-entries');
const { prepareEntry } = require('../scripts/prepare-history-order');

test('MongoDB dates and identifiers convert without changing nested content', () => {
  const value = firestoreValue({
    userId: { $oid: 'abc' }, createdAt: { $date: '2024-01-01T00:00:00Z' },
    resume: { summary: 'CV', skills: ['one', 'two'] }
  });
  assert.equal(value.mapValue.fields.userId.stringValue, 'abc');
  assert.equal(value.mapValue.fields.createdAt.timestampValue, '2024-01-01T00:00:00.000Z');
  assert.equal(value.mapValue.fields.resume.mapValue.fields.summary.stringValue, 'CV');
  assert.deepEqual(value.mapValue.fields.resume.mapValue.fields.skills.arrayValue.values, [{ stringValue: 'one' }, { stringValue: 'two' }]);
});

test('reimport skips an existing entry belonging to the owner without overwriting it', async () => {
  const originalFetch = global.fetch;
  const methods = [];
  global.fetch = async (url, options) => {
    methods.push(options.method || 'GET');
    if (options.method === 'PATCH') return new Response('{}', { status: 412 });
    return Response.json({ fields: { userId: { stringValue: 'owner' }, resume: { stringValue: 'edited content' } } });
  };
  try {
    const result = await importEntry({ _id: { $oid: 'id' }, userId: { $oid: 'owner' } },
      { projectId: 'demo', accessToken: 'fake', ownerId: 'owner' });
    assert.equal(result, 'existing');
    assert.deepEqual(methods, ['PATCH', 'GET']);
  } finally { global.fetch = originalFetch; }
});

test('a missing entry is created with an existence precondition', async () => {
  const originalFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return Response.json({}, { status: 200 });
  };
  try {
    const result = await importEntry({ _id: { $oid: 'id' }, userId: { $oid: 'owner' }, resume: { summary: 'CV' } },
      { projectId: 'demo', accessToken: 'fake', ownerId: 'owner' });
    assert.equal(result, 'created');
    assert.match(request.url, /currentDocument\.exists=false/);
    assert.equal(JSON.parse(request.options.body).fields.resume.mapValue.fields.summary.stringValue, 'CV');
  } finally { global.fetch = originalFetch; }
});

test('import reports Firestore errors instead of treating them as success', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => Response.json({ error: { message: 'Permission denied' } }, { status: 403 });
  try {
    await assert.rejects(importEntry({ _id: { $oid: 'id' }, userId: { $oid: 'owner' } },
      { projectId: 'demo', accessToken: 'fake', ownerId: 'owner' }), /403/);
  } finally { global.fetch = originalFetch; }
});

test('reimport rejects an entry ID owned by a different user', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => options.method === 'PATCH'
    ? new Response('{}', { status: 412 })
    : Response.json({ fields: { userId: { stringValue: 'other' } } });
  try {
    await assert.rejects(importEntry({ _id: { $oid: 'id' }, userId: { $oid: 'owner' } },
      { projectId: 'demo', accessToken: 'fake', ownerId: 'owner' }), /another user/);
  } finally { global.fetch = originalFetch; }
});

function fakeDatabase(data) {
  const writes = [];
  return {
    writes,
    collection: () => ({ doc: (id) => ({ id }) }),
    runTransaction: (callback) => callback({
      get: async () => ({ exists: !!data, data: () => data }),
      update: (reference, values) => writes.push(values)
    })
  };
}

test('history ordering preserves missing dates and only writes metadata', async () => {
  const db = fakeDatabase({ userId: 'owner', resume: 'original' });
  assert.equal(await prepareEntry(db, 'id', 'owner'), 'prepared');
  assert.equal(db.writes.length, 1);
  assert.deepEqual(Object.keys(db.writes[0]).sort(), ['historyCreatedAtMissing', 'historySortAt']);
  assert.equal(db.writes[0].historyCreatedAtMissing, true);
  assert.equal(db.writes[0].historySortAt.toMillis(), 0);
});

test('history ordering uses the original date and can be repeated safely', async () => {
  const date = Timestamp.fromMillis(1700000000000);
  const db = fakeDatabase({ userId: 'owner', createdAt: date, historySortAt: date, historyCreatedAtMissing: false });
  assert.equal(await prepareEntry(db, 'id', 'owner'), 'existing');
  assert.equal(db.writes.length, 0);
});

test('history ordering rejects wrong owners and conflicting metadata', async () => {
  const wrongOwner = fakeDatabase({ userId: 'other' });
  await assert.rejects(prepareEntry(wrongOwner, 'id', 'owner'), /another user/);
  const conflict = fakeDatabase({ userId: 'owner', historyCreatedAtMissing: false });
  await assert.rejects(prepareEntry(conflict, 'id', 'owner'), /conflicts/);
  assert.equal(wrongOwner.writes.length + conflict.writes.length, 0);
});
