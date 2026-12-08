require('dotenv').config();
const { Firestore, FieldPath } = require('@google-cloud/firestore');
const { prepareEntry } = require('./prepare-history-order');

async function backfill(db) {
  const collection = db.collection('entries');
  const counts = { prepared: 0, existing: 0, failed: 0 };
  let last = null;
  while (true) {
    let query = collection.orderBy(FieldPath.documentId()).select('userId').limit(100);
    if (last) query = query.startAfter(last);
    const batch = await query.get();
    for (const snapshot of batch.docs) {
      try {
        const ownerId = snapshot.get('userId');
        if (typeof ownerId !== 'string' || !ownerId) throw new Error('An entry has no valid owner.');
        counts[await prepareEntry(db, snapshot.id, ownerId)] += 1;
      } catch (error) {
        counts.failed += 1;
        console.error(error.message);
      }
    }
    if (batch.size < 100) break;
    last = batch.docs[batch.docs.length - 1];
  }
  return counts;
}

if (require.main === module) {
  const db = new Firestore();
  backfill(db).then((counts) => {
    console.log(JSON.stringify(counts));
    if (counts.failed) process.exitCode = 1;
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  }).finally(() => db.terminate());
}

module.exports = { backfill };
