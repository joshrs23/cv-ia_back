const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const db = require('./db');

function toFirestore(value) {
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (value instanceof Date || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(toFirestore);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toFirestore(item)]));
  }
  return value;
}

function fromFirestore(value) {
  if (value && typeof value.toDate === 'function') return value.toDate();
  if (Array.isArray(value)) return value.map(fromFirestore);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fromFirestore(item)]));
  }
  return value;
}

module.exports = function firestoreModel(SchemaModel, collectionName) {
  const collectionPrefix = process.env.FIRESTORE_COLLECTION_PREFIX || '';
  const collection = db.collection(`${collectionPrefix}${collectionName}`);

  function attach(document) {
    document.save = async function save() {
      const isNew = document.isNew;
      const changed = document.modifiedPaths().filter((path) => !path.includes('.'));
      await document.validate({ validateModifiedOnly: !isNew });

      if (collectionName === 'users' && document.isModified('password')) {
        document.password = await bcrypt.hash(document.password, 10);
        if (!changed.includes('password')) changed.push('password');
      }

      const now = new Date();
      if (isNew) document.createdAt = now;
      document.updatedAt = now;
      const plain = document.toObject({ depopulate: true, versionKey: false });
      delete plain._id;
      const reference = collection.doc(String(document._id));

      if (isNew && collectionName === 'users') {
        const emailReference = db.collection(`${collectionPrefix}user_emails`).doc(require('crypto').createHash('sha256').update(document.email).digest('hex'));
        await db.runTransaction(async (transaction) => {
          const [existingEmail, existingUsers] = await Promise.all([
            transaction.get(emailReference),
            transaction.get(collection.where('email', '==', document.email).limit(1))
          ]);
          if (existingEmail.exists || !existingUsers.empty) throw new Error('Email already registered');
          transaction.create(reference, toFirestore(plain));
          transaction.create(emailReference, { userId: String(document._id) });
        });
      } else if (isNew) {
        await reference.create(toFirestore(plain));
      } else {
        const updates = {};
        for (const path of changed) {
          if (path in plain) updates[path] = toFirestore(plain[path]);
        }
        updates.updatedAt = now;
        await reference.update(updates);
      }
      document.$isNew = false;
      document.$__.activePaths.clear('modify');
      return document;
    };
    document.deleteOne = async function deleteOne() {
      await collection.doc(String(document._id)).delete();
    };
    return document;
  }

  function hydrate(snapshot, selection) {
    if (!snapshot.exists) return null;
    const data = fromFirestore(snapshot.data());
    if (collectionName === 'users' && selection !== '+password') delete data.password;
    return attach(SchemaModel.hydrate({ ...data, _id: snapshot.id }));
  }

  function query(execute) {
    let selection = '';
    let ordering = null;
    return {
      select(value) { selection = value; return this; },
      sort(value) { ordering = value; return this; },
      then(resolve, reject) { return execute(selection, ordering).then(resolve, reject); }
    };
  }

  function Model(data) {
    return attach(new SchemaModel(data));
  }

  Model.create = async (data) => new Model(data).save();
  Model.findById = (id) => query(async (selection) => {
    if (!id || !mongoose.isValidObjectId(id)) return null;
    return hydrate(await collection.doc(String(id)).get(), selection);
  });
  Model.findOne = (filter) => query(async (selection) => {
    const field = collectionName === 'refresh_sessions' ? 'tokenHash' : 'email';
    const value = field === 'email' && typeof filter[field] === 'string'
      ? filter[field].trim().toLowerCase()
      : filter[field];
    const result = await collection.where(field, '==', value).limit(1).get();
    if (result.empty) return null;
    const document = hydrate(result.docs[0], selection);
    if (filter.revokedAt === null && document.revokedAt != null) return null;
    if (filter.expiresAt?.$gt && !(document.expiresAt > filter.expiresAt.$gt)) return null;
    return document;
  });
  Model.find = (filter) => query(async (selection, ordering) => {
    const result = await collection.where('userId', '==', String(filter.userId)).get();
    const documents = result.docs.map((snapshot) => hydrate(snapshot, selection));
    if (ordering?.createdAt) {
      documents.sort((a, b) => ((b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)) * -ordering.createdAt);
    }
    return documents;
  });
  Model.findByIdAndUpdate = async (id, data) => {
    const document = await Model.findById(id);
    if (!document) return null;
    document.set(data);
    await document.save();
    return document;
  };
  Model.updateMany = async (filter, update) => {
    const snapshots = await collection.where('userId', '==', String(filter.userId)).get();
    let batch = db.batch();
    let count = 0;
    let batchCount = 0;
    for (const snapshot of snapshots.docs) {
      if (filter.revokedAt === null && snapshot.data().revokedAt != null) continue;
      batch.update(snapshot.ref, { ...toFirestore(update.$set), updatedAt: new Date() });
      count += 1;
      batchCount += 1;
      if (batchCount === 500) {
        await batch.commit();
        batch = db.batch();
        batchCount = 0;
      }
    }
    if (batchCount) await batch.commit();
    return { modifiedCount: count };
  };

  return Model;
};
