// AI-to-AI transfer engine: state, seeded RNG, event log and plans.
import assert from 'node:assert/strict';
import { createWorld, ensureTransferState, TRANSFER_TUNING, transferRng, logTransfer, transferMetrics } from '../js/career.js';

const W = createWorld();
ensureTransferState(W);
assert.ok(Array.isArray(W.transferLog) && W.transferLog.length === 0);
assert.equal(typeof TRANSFER_TUNING.activity, 'number');
const a = transferRng({ ...W, rngSalt: 7 });
const b = transferRng({ ...W, rngSalt: 7 });
assert.equal(a(), b(), 'same seed must give the same first draw');
logTransfer(W, { kind: 'test' });
assert.equal(W.transferLog.length, 1);
logTransfer(W, { kind: 'deal', fee: 1000, value: 2000, fromTier: 1, toTier: 0 });
logTransfer(W, { kind: 'deal', fee: 0, value: 500, fromTier: 0, toTier: 2 });
const m = transferMetrics(W);
assert.equal(m.deals, 2);
assert.equal(m.freeShare, 0.5);
assert.equal(m.netSpendByTier[0], 1000 - 0);
console.log('transfer-ai state ok');
