# Campus Connect Chennai — Firebase Setup Guide

This app uses real **Firebase Authentication** and **Cloud Firestore** with strict **role-based access control** powered by a **Firebase Admin SDK custom claim (`role=admin`)**.

No fake password checks, `localStorage` role flags, or client-side admin role selectors exist in this repository. When `VITE_FIREBASE_*` variables are missing, the app clearly displays a **Setup Required** state and keeps authentication disabled until you connect your own Firebase project.

---

## 1. Create & Configure Your Firebase Project

1. Open the [Firebase Console](https://console.firebase.google.com/) and create (or select) your own Firebase project.
2. Enable **Authentication → Sign-in method → Email/Password**.
3. Create a **Cloud Firestore** database (Production mode).
4. Add a **Web App** in **Project Settings → General → Your Apps**, and copy the public web configuration into a local `.env.local` file based on `.env.example`:

```bash
cp .env.example .env.local
```

Fill in:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_DATABASE_ID` (leave blank if using the default Firestore database)

> **Security Note:** Never commit `.env.local` or any service account JSON key to GitHub. Only public `VITE_FIREBASE_*` web SDK config belongs in client environment variables.

---

## 2. Deploy Firestore Security Rules & Indexes

```bash
npm install -g firebase-tools
firebase login
firebase use <your-firebase-project-id>
firebase deploy --only firestore:rules,firestore:indexes
```

What `firestore.rules` enforces:

- **Events (`/events/{eventId}`):** Public and signed-in students can read `published` events. Only users whose verified Firebase ID token carries `role == 'admin'` can read draft events or create, update, or delete events.
- **Registrations (`/registrations/{registrationId}`):** Only authenticated students can create registrations for themselves (`userId == request.auth.uid`) on existing published events, and students can read/list only their own records. Only `role == 'admin'` accounts can read, update status on, or delete all registrations.
- **Default Deny:** Every other path is blocked by default.

---

## 3. Deploy the Trusted Admin SDK Cloud Function

The callable function `setAdminRole` lives in `functions/src/index.ts`. It strictly requires an existing caller whose ID token already contains `role == 'admin'`.

```bash
cd functions
npm install
cd ..
firebase deploy --only functions
```

---

## 4. Grant the Very First Admin (`role=admin`)

1. Create your admin user's account in **Firebase Console → Authentication → Users → Add user** (email + strong password).
2. Authenticate locally with Application Default Credentials (no service account JSON file committed to disk):

```bash
gcloud auth application-default login
export GOOGLE_CLOUD_PROJECT="<your-firebase-project-id>"
cd functions
node scripts/grant-first-admin.mjs admin@yourcollege.edu.in
```

3. Sign in through the app's **Admin Sign In** tab using that email and password. The client forces a token refresh (`getIdTokenResult(true)`) and verifies `claims.role === 'admin'` before unlocking the Admin Dashboard.
4. Once signed in as the first admin, you can grant or revoke `role=admin` for additional college coordinators through the deployed `setAdminRole` Cloud Function.

---

## 5. First-Time Sample Catalog Seeding

Once signed in with your `role=admin` account inside the app, open the **Admin Dashboard** and click **Seed 10 Chennai Sample Events** (optional one-time action) to populate Firestore with the initial events across Loyola College, Anna University, M.O.P. Vaishnav, Women’s Christian College, Madras Christian College, Stella Maris, SRM, and SSN.

---

## Review Before Production

Always review and test `firestore.rules` in the Firebase Emulator Suite before launching broadly to students.
