const fs = require('fs');
const crypto = require('crypto');
const { Firestore, Timestamp } = require('@google-cloud/firestore');

const expectedHash = 'b8726dc2653665825446ec4be8d2ec79336fdb7b64426c05add9ea62ea6067ac';

function selectHistoricalEntries(allEntries, ownerId) {
  const ids = allEntries.filter((entry) => entry.userId?.$oid === ownerId)
    .map((entry) => entry._id?.$oid).sort();
  const hash = crypto.createHash('sha256').update(ids.join('\n')).digest('hex');
  if (ids.length !== 151 || new Set(ids).size !== 151 || hash !== expectedHash) {
    throw new Error('Historical entry selection does not match the verified backup.');
  }
  return ids;
}

async function prepareEntry(db, id, ownerId) {
  const reference = db.collection('entries').doc(id);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) throw new Error('A historical entry is missing.');
    const data = snapshot.data();
    if (data.userId !== ownerId) throw new Error('A historical entry belongs to another user.');
    const missing = data.createdAt == null;
    if (!missing && !(data.createdAt instanceof Timestamp)) throw new Error('A historical entry has an invalid creation date.');
    const sortAt = missing ? Timestamp.fromMillis(0) : data.createdAt;
    if (data.historySortAt !== undefined || data.historyCreatedAtMissing !== undefined) {
      if (!(data.historySortAt instanceof Timestamp) || !data.historySortAt.isEqual(sortAt) || data.historyCreatedAtMissing !== missing) {
        throw new Error('Existing history ordering metadata conflicts with the entry.');
      }
      return 'existing';
    }
    transaction.update(reference, { historySortAt: sortAt, historyCreatedAtMissing: missing });
    return 'prepared';
  });
}

async function main() {
  require('dotenv').config();
  const ownerId = process.env.HISTORICAL_USER_ID;
  if (!ownerId || !process.argv[2]) throw new Error('Set HISTORICAL_USER_ID and provide the JSON backup path.');
  const ids = selectHistoricalEntries(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), ownerId);
  const db = new Firestore();
  const counts = { prepared: 0, existing: 0, failed: 0 };
  try {
    for (const id of ids) {
      try {
        counts[await prepareEntry(db, id, ownerId)] += 1;
      } catch (error) {
        counts.failed += 1;
        console.error(error.message);
      }
    }
    console.log(JSON.stringify(counts));
    if (counts.failed) process.exitCode = 1;
  } finally {
    await db.terminate();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { selectHistoricalEntries, prepareEntry };
