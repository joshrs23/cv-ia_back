const { FieldPath, Timestamp } = require('@google-cloud/firestore');
const db = require('../models/db');
const Entries = require('../models/entries');

function invalidQuery(message) {
  const error = new Error(message);
  error.code = 'INVALID_HISTORY_QUERY';
  return error;
}

function decodeCursor(value, userId, search) {
  if (typeof value !== 'string' || value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw invalidQuery('Invalid history cursor.');
  }
  try {
    const raw = Buffer.from(value, 'base64url');
    if (raw.toString('base64url') !== value) throw new Error('Invalid encoding');
    const cursor = JSON.parse(raw.toString('utf8'));
    if (cursor.v !== 1 || cursor.u !== userId || cursor.q !== search ||
        typeof cursor.i !== 'string' || !cursor.i || cursor.i.includes('/') || cursor.i.length > 1500 ||
        !Number.isSafeInteger(cursor.s) || !Number.isInteger(cursor.n) || cursor.n < 0 || cursor.n > 999999999) {
      throw new Error('Invalid values');
    }
    return { timestamp: new Timestamp(cursor.s, cursor.n), id: cursor.i };
  } catch {
    throw invalidQuery('Invalid history cursor.');
  }
}

function encodeCursor(snapshot, userId, search) {
  const time = snapshot.get('historySortAt');
  return Buffer.from(JSON.stringify({ v: 1, u: userId, q: search, i: snapshot.id, s: time.seconds, n: time.nanoseconds })).toString('base64url');
}

async function listHistoryPage({ userId, limit, cursor, search }) {
  if (limit !== undefined && (typeof limit !== 'string' || !/^[1-9]\d*$/.test(limit))) {
    throw invalidQuery('Invalid history page size.');
  }
  const pageSize = limit === undefined ? 10 : Number(limit);
  if (!Number.isSafeInteger(pageSize) || pageSize > 50) throw invalidQuery('Invalid history page size.');
  if (search !== undefined && typeof search !== 'string') throw invalidQuery('Invalid history search.');
  const term = (search || '').trim().toLowerCase();
  const start = cursor === undefined ? null : decodeCursor(cursor, userId, term);
  const prefix = process.env.FIRESTORE_COLLECTION_PREFIX || '';
  let query = db.collection(`${prefix}entries`).where('userId', '==', userId)
    .orderBy('historySortAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (start) query = query.startAfter(start.timestamp, start.id);

  const matches = [];
  const batchSize = term ? 100 : pageSize + 1;
  while (matches.length <= pageSize) {
    const batch = await query.limit(batchSize).get();
    for (const snapshot of batch.docs) {
      const data = snapshot.data();
      const found = !term || [data.company, data.position, data.cvLanguage || 'English']
        .some((field) => String(field || '').toLowerCase().includes(term));
      if (found) matches.push(snapshot);
      if (matches.length > pageSize) break;
    }
    if (matches.length > pageSize || batch.size < batchSize) break;
    const last = batch.docs[batch.docs.length - 1];
    query = query.startAfter(last.get('historySortAt'), last.id);
  }

  const page = matches.slice(0, pageSize);
  return {
    entries: page.map((snapshot) => Entries.fromSnapshot(snapshot)),
    nextCursor: matches.length > pageSize ? encodeCursor(page[page.length - 1], userId, term) : null
  };
}

module.exports = { listHistoryPage };
