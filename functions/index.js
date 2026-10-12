'use strict';

const { initializeApp } = require('firebase-admin/app');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const {
  assertPositiveCents,
  planTransfer,
  planMove,
  sumAccountBalance
} = require('./ledger');

initializeApp();
const db = getFirestore();
const REGION = 'us-central1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireUid(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in before making this request.');
  return uid;
}

function readRequestId(value) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new HttpsError('invalid-argument', 'requestId must be a UUID generated for this operation.');
  }
  return value.toLowerCase();
}

function readAmount(value) {
  try {
    return assertPositiveCents(value);
  } catch (error) {
    throw new HttpsError('invalid-argument', 'amountCents must be a positive whole number of cents.');
  }
}

function activeProfile(snapshot) {
  if (!snapshot.exists) return null;
  const profile = snapshot.data();
  if (profile.status !== 'active' || typeof profile.clubId !== 'string' || !profile.clubId) return null;
  return profile;
}

function planFailure(error) {
  if (error instanceof HttpsError) return error;
  if (error instanceof RangeError && error.message === 'insufficient_funds') {
    return new HttpsError('failed-precondition', 'Insufficient funds.');
  }
  if (error instanceof RangeError || error instanceof TypeError) {
    return new HttpsError('invalid-argument', error.message);
  }
  return new HttpsError('internal', 'The ledger operation could not be completed.');
}

/**
 * Reads derived balances inside the Firestore transaction. Each account's lock
 * document is also read and updated in that same transaction so concurrent
 * postings to the same account conflict and are retried rather than overspend.
 * The lock contains only a revision marker; it is never a balance snapshot.
 */
async function readLedgerState(transaction, clubId, accountIds) {
  const clubRef = db.collection('clubs').doc(clubId);
  const sortedIds = [...new Set(accountIds)].sort();
  const lockSnapshots = new Map();
  for (const accountId of sortedIds) {
    const lockRef = clubRef.collection('accountLocks').doc(accountId);
    lockSnapshots.set(accountId, { ref: lockRef, snapshot: await transaction.get(lockRef) });
  }

  const balances = new Map();
  for (const accountId of sortedIds) {
    const entriesQuery = clubRef.collection('ledgerEntries')
      .where('accountIds', 'array-contains', accountId);
    const snapshot = await transaction.get(entriesQuery);
    const entries = snapshot.docs.map(doc => doc.data());
    balances.set(accountId, sumAccountBalance(entries, accountId));
  }
  return { balances, lockSnapshots };
}

function bumpLocks(transaction, lockSnapshots) {
  for (const { ref, snapshot } of lockSnapshots.values()) {
    const revision = snapshot.exists ? snapshot.get('revision') : 0;
    if (!Number.isSafeInteger(revision) || revision < 0) {
      throw new HttpsError('internal', 'An account lock marker is malformed.');
    }
    transaction.set(ref, { revision: revision + 1, touchedAt: FieldValue.serverTimestamp() });
  }
}

function appendLedgerEntry(transaction, { clubRef, requestRef, requestId, uid, operation, legs, memo, profile }) {
  const entryRef = clubRef.collection('ledgerEntries').doc();
  const accountIds = legs.map(leg => leg.accountId).sort();
  transaction.create(entryRef, {
    kind: operation,
    memo,
    createdBy: uid,
    createdAt: FieldValue.serverTimestamp(),
    requestId,
    accountIds,
    legs
  });
  transaction.create(requestRef, {
    uid,
    clubId: profile.clubId,
    operation,
    entryId: entryRef.id,
    createdAt: FieldValue.serverTimestamp()
  });
  return entryRef.id;
}

const rpcTransfer = onCall({ region: REGION }, async request => {
  const uid = requireUid(request);
  const toUid = request.data && request.data.toUid;
  const amountCents = readAmount(request.data && request.data.amountCents);
  const requestId = readRequestId(request.data && request.data.requestId);
  const rawNote = request.data && request.data.note;
  if (typeof toUid !== 'string' || toUid.length < 1 || toUid.length > 128 || toUid === uid) {
    throw new HttpsError('invalid-argument', 'toUid must identify another club member.');
  }
  if (rawNote !== undefined && (typeof rawNote !== 'string' || rawNote.length > 120)) {
    throw new HttpsError('invalid-argument', 'note must be text of at most 120 characters.');
  }
  const note = (rawNote || '').trim();
  const requestRef = db.collection('processedRequests').doc(`${uid}_${requestId}`);

  try {
    return await db.runTransaction(async transaction => {
      const requestSnapshot = await transaction.get(requestRef);
      if (requestSnapshot.exists) throw new HttpsError('already-exists', 'This request has already been processed.');
      const senderSnapshot = await transaction.get(db.collection('members').doc(uid));
      const recipientSnapshot = await transaction.get(db.collection('members').doc(toUid));
      const sender = activeProfile(senderSnapshot);
      const recipient = activeProfile(recipientSnapshot);
      if (!sender) throw new HttpsError('failed-precondition', 'Your active club membership is not set up yet.');
      if (!recipient || recipient.clubId !== sender.clubId) {
        throw new HttpsError('not-found', 'Recipient is not an active member of your club.');
      }

      const fromAccountId = `wallet:${uid}`;
      const toAccountId = `wallet:${toUid}`;
      const clubRef = db.collection('clubs').doc(sender.clubId);
      const state = await readLedgerState(transaction, sender.clubId, [fromAccountId, toAccountId]);
      const plan = planTransfer({
        fromAccountId,
        toAccountId,
        amountCents,
        fromBalanceCents: state.balances.get(fromAccountId)
      });
      bumpLocks(transaction, state.lockSnapshots);
      const memo = note ? `Transfer — ${note}` : 'Club member transfer';
      const entryId = appendLedgerEntry(transaction, {
        clubRef, requestRef, requestId, uid, operation: 'transfer', legs: plan.legs, memo, profile: sender
      });
      return { entryId, newBalanceCents: plan.senderBalanceCents };
    });
  } catch (error) {
    throw planFailure(error);
  }
});

const rpcMove = onCall({ region: REGION }, async request => {
  const uid = requireUid(request);
  const direction = request.data && request.data.direction;
  const amountCents = readAmount(request.data && request.data.amountCents);
  const requestId = readRequestId(request.data && request.data.requestId);
  if (!['wallet_to_savings', 'savings_to_wallet'].includes(direction)) {
    throw new HttpsError('invalid-argument', 'direction must be wallet_to_savings or savings_to_wallet.');
  }
  const requestRef = db.collection('processedRequests').doc(`${uid}_${requestId}`);

  try {
    return await db.runTransaction(async transaction => {
      const requestSnapshot = await transaction.get(requestRef);
      if (requestSnapshot.exists) throw new HttpsError('already-exists', 'This request has already been processed.');
      const memberSnapshot = await transaction.get(db.collection('members').doc(uid));
      const member = activeProfile(memberSnapshot);
      if (!member) throw new HttpsError('failed-precondition', 'Your active club membership is not set up yet.');

      const walletAccountId = `wallet:${uid}`;
      const savingsAccountId = `savings:${uid}`;
      const clubRef = db.collection('clubs').doc(member.clubId);
      const state = await readLedgerState(transaction, member.clubId, [walletAccountId, savingsAccountId]);
      const plan = planMove({
        direction,
        walletAccountId,
        savingsAccountId,
        amountCents,
        walletBalanceCents: state.balances.get(walletAccountId),
        savingsBalanceCents: state.balances.get(savingsAccountId)
      });
      bumpLocks(transaction, state.lockSnapshots);
      const entryId = appendLedgerEntry(transaction, {
        clubRef, requestRef, requestId, uid, operation: 'move', legs: plan.legs,
        memo: direction === 'wallet_to_savings' ? 'Move to savings' : 'Move to wallet', profile: member
      });
      return {
        entryId,
        walletBalanceCents: plan.walletBalanceCents,
        savingsBalanceCents: plan.savingsBalanceCents
      };
    });
  } catch (error) {
    throw planFailure(error);
  }
});

module.exports = { rpcTransfer, rpcMove };
