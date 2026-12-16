// AI-to-AI transfer engine: state, seeded RNG, event log, club plans and need slots.
import assert from 'node:assert/strict';
import {
  createWorld, ensureTransferState, TRANSFER_TUNING, transferRng, logTransfer, transferMetrics,
  clubPlan, refreshPlans, squadQuality,
} from '../js/career.js';

const W = createWorld();

// 1. State, tuning, seeded RNG and the event log
{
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
  assert.equal(m.netSpendByTier[0], 1000);
}

// 2. Club plans and identity
{
  const top = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
  const low = W.teams.find(t => t.tier === 2 && t.id !== W.userTeamId);
  const pTop = clubPlan(W, top);
  assert.ok(['win-now', 'balanced', 'develop', 'rebuild'].includes(pTop.direction));
  assert.equal(clubPlan(W, top), pTop, 'plan is cached within a window');
  const id1 = pTop.identity;
  refreshPlans(W);
  const id2 = clubPlan(W, top).identity;
  assert.deepEqual(id2, id1, 'identity is stable across a refresh');
  assert.ok(['win-now', 'balanced'].includes(pTop.direction), `top club direction ${pTop.direction}`);
  assert.ok(['develop', 'balanced', 'rebuild'].includes(clubPlan(W, low).direction));
  assert.ok(squadQuality(W, top) > 0 && squadQuality(W, top) <= 99);
}

console.log('transfer-ai state ok');
