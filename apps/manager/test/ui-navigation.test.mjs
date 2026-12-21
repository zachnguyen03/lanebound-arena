// Run: npx tsx apps/manager/test/ui-navigation.test.mjs
// Focused tests for Dashboard -> Inbox deep links and stale inbox filter resets.
import assert from 'node:assert/strict';
import {
  sponsorOfferMailId,
  sponsorOfferReviewTarget,
  applyInboxTarget,
  resetInboxFilters,
  INBOX_FILTER_DEFAULTS,
} from '../js/ui/state.js';

// 1. Sponsor offer Review resolves to the specific offer mail (prefer unarchived) and falls back to finance.
{
  const W = {
    inbox: [
      { id: 10, title: 'Old sponsor mail', archived: true, read: true, cat: 'board', data: { offer: 'o2' } },
      { id: 11, title: 'Sponsor package', archived: false, read: false, cat: 'board', data: { offer: 'o1' } },
      { id: 12, title: 'Another sponsor mail', archived: false, read: true, cat: 'board', data: { offer: 'o1' } },
      { id: 13, title: 'News', archived: false, read: true, cat: 'news', data: {} },
    ],
  };
  assert.equal(sponsorOfferMailId(W, 'o1'), 11, 'prefer the unarchived mail for the offer');
  assert.equal(sponsorOfferMailId(W, 'o2'), 10, 'archived offer mails can still be targeted');
  assert.deepEqual(sponsorOfferReviewTarget(W, 'o1'), { href: '#/inbox', targetId: 11 });
  assert.deepEqual(sponsorOfferReviewTarget(W, 'missing'), { href: '#/club/finance', targetId: null }, 'missing mail falls back to Club finance');
}

// 2. Targeting a message clears stale category/archive/action/search filters, selects and reads it.
{
  const W = {
    inbox: [
      { id: 20, title: 'Decision', archived: false, read: false, cat: 'board', data: { offer: 'o9' } },
      { id: 21, title: 'News', archived: false, read: false, cat: 'news', data: {} },
    ],
  };
  const filters = { cat: 'news', archived: true, actionOnly: true, query: 'nothing', sel: 21 };
  const targeted = applyInboxTarget(20, filters, W.inbox);
  assert.equal(targeted.id, 20);
  assert.deepEqual(filters, { cat: 'all', archived: false, actionOnly: false, query: '', sel: 20 });
  assert.equal(W.inbox[0].read, true, 'targeted message is marked read');
  assert.equal(W.inbox[1].read, false, 'other messages are untouched');

  const stale = { cat: 'offer', archived: true, actionOnly: true, query: 'q', sel: 21 };
  resetInboxFilters(stale, 20);
  assert.deepEqual(stale, { ...INBOX_FILTER_DEFAULTS, sel: 20 });

  // Unknown target clears stale selection instead of leaving a previous message selected.
  const missing = { cat: 'offer', archived: true, actionOnly: true, query: 'q', sel: 21 };
  assert.equal(applyInboxTarget(999, missing, W.inbox), null);
  assert.deepEqual(missing, { ...INBOX_FILTER_DEFAULTS, sel: null });
}

console.log('ui-navigation.test.mjs ok');
