const admin = require('firebase-admin');

// Initialize with your Firebase credentials
// Download serviceAccountKey.json from Firebase Console
// Project Settings > Service Accounts > Generate New Private Key

try {
  const serviceAccount = require('./serviceAccountKey.json');
  
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: "https://YOUR-PROJECT-ID.firebaseio.com"
  });
  
  const db = admin.firestore();
  console.log('✅ Firebase initialized');
  
  module.exports = { admin, db };
} catch (error) {
  console.log('⚠️ Firebase not configured, using local storage');
  module.exports = { admin: null, db: null };
}
