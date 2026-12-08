const mongoose = require('mongoose');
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

      const now = new Date();
      if (isNew) document.createdAt = now;
      document.updatedAt = now;
      const plain = document.toObject({ depopulate: true, versionKey: false });
      delete plain._id;
      if (isNew && collectionName === 'entries') {
        plain.historySortAt = now;
        plain.historyCreatedAtMissing = false;
      }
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
    if (collectionName === 'users') delete data.password;
    if (collectionName === 'entries') {
      delete data.historySortAt;
      delete data.historyCreatedAtMissing;
    }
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
  Model.fromSnapshot = (snapshot) => hydrate(snapshot, '');
  Model.findById = (id) => query(async (selection) => {
    if (!id || !mongoose.isValidObjectId(id)) return null;
    return hydrate(await collection.doc(String(id)).get(), selection);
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
  return Model;
};
