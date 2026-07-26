import { describe, expect, it } from 'vitest';
import { mergeMany, mergeMessage } from './merge.js';
import { applyReaction } from './useReact.js';
import type { Message } from './api.js';

const msg = (over: Partial<Message> = {}): Message => ({
  id: over.id ?? 'm1',
  conversationId: 'c1',
  senderId: 'u1',
  senderName: 'Ada',
  body: 'hi',
  seq: over.seq ?? 1,
  createdAt: '2026-07-20T10:00:00.000Z',
  attachments: [],
  reactions: [],
  ...over,
});

describe('mergeMessage — the no-double-render guarantee (§4.5)', () => {
  it('reconciles an optimistic row by clientMsgId instead of inserting', () => {
    const optimistic = msg({ id: 'tmp-1', clientMsgId: 'cid-1', seq: Number.MAX_SAFE_INTEGER, pending: true });
    const real = msg({ id: 'real-1', clientMsgId: 'cid-1', seq: 5 });
    const out = mergeMessage([optimistic], real);
    expect(out).toHaveLength(1); // replaced in place, NOT appended
    expect(out[0]!.id).toBe('real-1');
    expect(out[0]!.pending).toBeUndefined();
  });

  it('dedupes by id when the same message arrives twice (backfill + socket race)', () => {
    const m = msg({ id: 'x', seq: 3 });
    const out = mergeMessage([m], { ...m });
    expect(out).toHaveLength(1);
  });

  it('appends a genuinely new message and keeps seq order', () => {
    const out = mergeMessage([msg({ id: 'a', seq: 1 }), msg({ id: 'c', seq: 3 })], msg({ id: 'b', seq: 2 }));
    expect(out.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  it('mergeMany is idempotent — replaying a whole backfill twice changes nothing', () => {
    const start = [msg({ id: 'a', seq: 1 })];
    const backfill = [msg({ id: 'b', seq: 2 }), msg({ id: 'c', seq: 3 })];
    const once = mergeMany(start, backfill);
    const twice = mergeMany(once, backfill);
    expect(twice.map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(twice).toHaveLength(3);
  });
});

describe('applyReaction — optimistic reaction maths', () => {
  it('adds my reaction with a count of 1', () => {
    const out = applyReaction(msg(), 'check', true, 'Ada');
    expect(out.reactions).toHaveLength(1);
    expect(out.reactions[0]).toMatchObject({ key: 'check', count: 1, reactedByMe: true });
    expect(out.reactions[0]!.reactedBy).toContain('Ada');
  });

  it('increments an existing reaction rather than duplicating the chip', () => {
    const withOne = applyReaction(msg(), 'up', false, 'Bo');
    const withTwo = applyReaction(withOne, 'up', true, 'Ada');
    expect(withTwo.reactions).toHaveLength(1);
    expect(withTwo.reactions[0]!.count).toBe(2);
  });

  it('removing the last holder drops the chip entirely (zero count → zero pixels)', () => {
    const withOne = applyReaction(msg(), 'up', true, 'Ada');
    const removed = applyReaction(withOne, 'up', false, 'Ada', true);
    expect(removed.reactions).toHaveLength(0);
  });

  it('removing one of two keeps the chip and decrements', () => {
    let m = applyReaction(msg(), 'up', false, 'Bo');
    m = applyReaction(m, 'up', true, 'Ada');
    const removed = applyReaction(m, 'up', false, 'Ada', true);
    expect(removed.reactions).toHaveLength(1);
    expect(removed.reactions[0]!.count).toBe(1);
    expect(removed.reactions[0]!.reactedByMe).toBe(false);
  });

  it('keeps chips in curated-set order regardless of arrival order', () => {
    let m = applyReaction(msg(), 'question', true, 'Ada'); // last in the set
    m = applyReaction(m, 'up', false, 'Bo'); // first in the set
    m = applyReaction(m, 'thanks', false, 'Cy'); // middle
    expect(m.reactions.map((r) => r.key)).toEqual(['up', 'thanks', 'question']);
  });

  it('removing a reaction that was never there is a no-op', () => {
    const out = applyReaction(msg(), 'eyes', false, 'Ada', true);
    expect(out.reactions).toHaveLength(0);
  });
});
