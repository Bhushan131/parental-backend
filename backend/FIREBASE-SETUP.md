# Firebase Setup

1. Go to Firebase Console: https://console.firebase.google.com
2. Create a new project or select existing
3. Go to Project Settings > Service Accounts
4. Click "Generate New Private Key"
5. Save as `serviceAccountKey.json` in the `backend/` folder
6. Update `databaseURL` in `firebase-config.js` with your project ID

## Without Firebase
The app works without Firebase using local memory storage.
