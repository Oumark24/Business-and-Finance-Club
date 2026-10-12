# Business & Finance Club — MH Orbs

A static frontend prototype for a school club's **simulated** virtual economy. It does not process real money or execute real financial trades.

## Backend choice: Firebase

Use **Firebase Authentication + Cloud Firestore + callable Cloud Functions** for the shared, cross-device backend. The existing `index.html` remains the client-side demo for now; it has not been connected to Firebase.

The first backend slice is intentionally small:

- `rpcTransfer`: authenticated member-to-member wallet transfers within one club.
- `rpcMove`: authenticated wallet-to-savings and savings-to-wallet moves.
- All amounts are positive integer cents; no floating-point money values.
- Each operation appends one balanced, double-entry document. Balances are recalculated from ledger legs and are not stored as authoritative account values.
- Firestore transaction lock markers serialize concurrent updates to the same accounts. They store only revisions, never balances.
- Request UUIDs make operations idempotent. Clients cannot directly create, update, or delete ledger entries, member roles, lock markers, or processed-request records.
- Firebase Auth and Firestore emulators are configured for local testing. No members, clubs, invitations, or student records have been created or seeded.

The rules currently expect an approved server-provisioned `members/{uid}` document with `clubId`, `status: "active"`, `displayName`, and `role`. Enrollment, invitation-code issuance, initial simulated balances, and the final club-role policy remain deliberately unimplemented until they are agreed. The current demo seed data is not migrated.

## Local checks

From the repository root:

```sh
cp .firebaserc.example .firebaserc
cd functions
npm install
npm test
cd ..
npx firebase-tools emulators:start --only auth,firestore,functions
```

The `demo-mh-orbs-local` project alias is for Emulator Suite use only and cannot be deployed as a real Firebase project. Emulator services use ports 9099 (Auth), 8080 (Firestore), 5001 (Functions), and 4000 (emulator UI). Local tests do not need a Firebase login or real project credentials.

## Real Firebase project setup

Access to the owner's test Firebase project is confirmed. The local `.firebaserc` maps alias `test` to that project and leaves `default` set to `demo-mh-orbs-local`; `.firebaserc` stays untracked and must not be committed. The cloud project currently has no Firestore database and the Firestore API is disabled. Creating a hosted database requires selecting a location, a durable data-residency choice. No real member or student records have been loaded. Do not commit `.firebaserc`, service-account credentials, or private keys. Firebase web configuration is designed to be public, but the client should only be connected after the rules and Auth settings are deployed and reviewed.

**Do not enable billing or deploy Cloud Functions.** The owner has explicitly said not to add a credit card to any service. Cloud Functions deployment requires the Blaze plan and may incur charges, so keep functions in the emulator. Do not connect the client until the database location, Auth enrollment, and club role/invitation policies are confirmed.

## Backend files

- `firebase.json` — emulator and deployment configuration.
- `firestore.rules` — default-deny access, member-scoped reads, and no direct client ledger writes.
- `firestore.indexes.json` — index declarations.
- `functions/index.js` — callable transfer and move operations.
- `functions/ledger.js` — pure integer-cent and double-entry logic.
- `functions/test/ledger.test.js` — unit tests for the core ledger invariants.

Official references: [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started), [Cloud Functions for Firebase](https://firebase.google.com/docs/functions), and [Local Emulator Suite](https://firebase.google.com/docs/emulator-suite).
