const fs = require('fs');
const crypto = require('crypto');

const expectedHash = 'b8726dc2653665825446ec4be8d2ec79336fdb7b64426c05add9ea62ea6067ac';

function firestoreValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (value && typeof value === 'object') {
    if (Object.keys(value).length === 1 && value.$oid) return { stringValue: value.$oid };
    if (Object.keys(value).length === 1 && value.$date) {
      const date = new Date(value.$date);
      if (!Number.isFinite(date.getTime())) throw new Error('Invalid date in backup.');
      return { timestampValue: date.toISOString() };
    }
    return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, firestoreValue(item)])) } };
  }
  throw new Error('Unsupported value in backup.');
}

async function importEntry(entry, { projectId, accessToken, ownerId }) {
  const { _id, ...data } = entry;
  const path = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/entries/${encodeURIComponent(_id.$oid)}`;
  const response = await fetch(`${path}?currentDocument.exists=false`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, firestoreValue(value)])) })
  });
  if (response.ok) return 'created';
  if (response.status === 409 || response.status === 400 || response.status === 412) {
    const existing = await fetch(path, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (existing.ok) {
      const document = await existing.json();
      if (document.fields?.userId?.stringValue !== ownerId) {
        throw new Error('An entry ID belongs to another user; it was not overwritten.');
      }
      return 'existing';
    }
  }
  const error = await response.json().catch(() => ({}));
  throw new Error(`Firestore returned ${response.status}: ${error.error?.message || 'unknown error'}`);
}

async function main() {
  const { GOOGLE_CLOUD_PROJECT: projectId, FIRESTORE_IMPORT_TOKEN: accessToken, HISTORICAL_USER_ID: ownerId } = process.env;
  const sourcePath = process.argv[2];
  if (!projectId || !accessToken || !ownerId || !sourcePath) {
    throw new Error('Set GOOGLE_CLOUD_PROJECT, FIRESTORE_IMPORT_TOKEN and HISTORICAL_USER_ID, and provide the JSON file path.');
  }
  const allEntries = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const entries = allEntries.filter((entry) => entry.userId?.$oid === ownerId);
  const sortedIds = entries.map((entry) => entry._id?.$oid).sort();
  const idHash = crypto.createHash('sha256').update(sortedIds.join('\n')).digest('hex');
  if (entries.length !== 151 || new Set(sortedIds).size !== 151 || idHash !== expectedHash) {
    throw new Error('Historical entry selection does not match the verified backup.');
  }
  const counts = { created: 0, existing: 0, failed: 0 };
  for (const entry of entries) {
    try {
      counts[await importEntry(entry, { projectId, accessToken, ownerId })] += 1;
    } catch (error) {
      counts.failed += 1;
      console.error(error.message);
    }
  }
  console.log(JSON.stringify(counts));
  if (counts.failed) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { firestoreValue, importEntry };
