const crypto = require('crypto');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const db = require('../models/db');

if (!getApps().length) initializeApp();

async function resolveFirebaseUser(token) {
  const identity = await getAuth().verifyIdToken(token, true);
  if (identity.firebase?.sign_in_provider !== 'google.com' || !identity.email_verified || !identity.email) {
    throw new Error('A verified Google account is required');
  }

  const email = identity.email.trim().toLowerCase();
  const prefix = process.env.FIRESTORE_COLLECTION_PREFIX || '';
  const users = db.collection(`${prefix}users`);
  const identityRef = db.collection(`${prefix}auth_identities`).doc(identity.uid);
  const emailRef = db.collection(`${prefix}user_emails`).doc(crypto.createHash('sha256').update(email).digest('hex'));

  const userId = await db.runTransaction(async (transaction) => {
    const identitySnapshot = await transaction.get(identityRef);
    if (identitySnapshot.exists) return identitySnapshot.data().userId;

    const [emailSnapshot, matches] = await Promise.all([
      transaction.get(emailRef),
      transaction.get(users.where('email', '==', email).limit(2))
    ]);
    if (matches.size > 1) throw new Error('Multiple profiles match this email');

    if (!matches.empty) {
      const existing = matches.docs[0];
      const allowedLegacyId = process.env.LEGACY_FIRESTORE_USER_ID;
      if (!allowedLegacyId || existing.id !== allowedLegacyId || !email.endsWith('@gmail.com')) {
        throw new Error('Existing profile requires account linking');
      }
      if (emailSnapshot.exists && emailSnapshot.data().userId !== existing.id) {
        throw new Error('Email belongs to another profile');
      }
      transaction.create(identityRef, { userId: existing.id, createdAt: new Date() });
      if (!emailSnapshot.exists) transaction.create(emailRef, { userId: existing.id });
      return existing.id;
    }

    if (emailSnapshot.exists) throw new Error('Email belongs to another profile');
    const newId = crypto.randomBytes(12).toString('hex');
    const now = new Date();
    transaction.create(users.doc(newId), {
      email,
      name: identity.name || email.split('@')[0],
      linkedin: '', github: '', phone: '', location: '', about: '',
      cvLanguage: 'English',
      skills: [], languages: [], experiences: [], educations: [], projects: [], awards: [],
      cvPdfPath: '', active: true, ftime: true, createdAt: now, updatedAt: now
    });
    transaction.create(emailRef, { userId: newId });
    transaction.create(identityRef, { userId: newId, createdAt: now });
    return newId;
  });

  return { userId, type: 'access' };
}

module.exports = { resolveFirebaseUser };
