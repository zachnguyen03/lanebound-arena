import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, team, loanTargets, loanOutPlayer, recallLoan, loanRecallInfo, returnAcademyLoans, aiAcademyLoans, applyTierMoves } from '../js/career.js';
const W = createWorld(); newSeason(W);
const u = W.teams.find(t => t.tier === 0 && t.region === 'Westmark' && t.academy.length); setUserTeam(W, u.id);
const p = W.players[u.academy[0]];
const dests = loanTargets(W, p);
assert.ok(dests.length && dests.every(t => t.region === u.region && t.tier > 0 && t.id !== u.id));
const far = W.teams.find(t => t.region !== u.region && t.tier === 1);
assert.equal(loanOutPlayer(W, p.id, far.id).ok, false, 'other region refused');
const top = W.teams.find(t => t.region === u.region && t.tier === 0 && t.id !== u.id);
assert.equal(loanOutPlayer(W, p.id, top.id).ok, false, 'top league refused');
assert.ok(loanOutPlayer(W, p.id, dests[0].id).ok);
assert.ok(p.loan.academy && p.loan.untilSplit === 'spring');
assert.equal(p.loan.startSplit, 'spring');
assert.equal(p.loan.recallFrom, 'summer');
assert.equal(loanRecallInfo(W, p).eligible, false, 'Academy loan cannot be recalled before its starting split ends');
const earlyRecall = recallLoan(W, p.id);
assert.equal(earlyRecall.ok, false);
assert.ok(p.loan, 'Rejected early recall keeps the academy loan intact');
// Host promoted to top league -> loan ends.
applyTierMoves(W, [{ id: dests[0].id, to: 0 }]);
assert.ok(!p.loan && p.teamId === u.id && p.squad === 'academy');
// Split end returns academy loans.
const host2 = loanTargets(W, p)[0]; loanOutPlayer(W, p.id, host2.id);
const springLoans = Object.values(W.players).filter(q => q.loan?.academy && q.loan.untilSplit === 'spring').length; // includes AI loans made by newSeason
assert.equal(returnAcademyLoans(W, { split: 'spring' }), springLoans); assert.ok(springLoans >= 1 && !p.loan);
assert.ok(!Object.values(W.players).some(q => q.loan?.academy));
// AI loans: only when interested, never into the user's club, never cross-region.
const n = aiAcademyLoans(W);
for (const q of Object.values(W.players).filter(q => q.loan?.academy && q.loan.from !== u.id)) {
  const host = team(W, q.teamId), parent = team(W, q.loan.from);
  assert.ok(host.region === parent.region && host.tier > 0 && host.id !== u.id && host.starters.includes(q.id), 'interested = starts at host');
}
assert.ok(n > 0 && Object.values(W.players).some(q => q.loan?.academy));
console.log('academy-loans ok');
