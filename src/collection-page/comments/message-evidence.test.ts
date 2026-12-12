import { expect, it } from 'vitest';
import { commentSourceSchema, messageSchema } from '../../collection-file';
import type { Thread } from '../../collection-file';
import { TargetEvidence, DiscussionNumbering, Reference } from '../../domain/evidence';

it('stores file references without embedding binary content', () => {
  const size = 6000000;
  expect(
    commentSourceSchema.safeParse({
      type: 'file',
      name: 'design.png',
      mediaType: 'image/png',
      size,
      asset: {
        id: '1765514718587.png',
        name: 'design.png',
        mediaType: 'image/png',
        size,
        location: { type: 'local', path: 'assets/1765514718587.png' },
      },
    }).success,
  ).toBe(true);
});

it('keeps typed evidence and a separate anchor on replies', () => {
  const reply = messageSchema.parse({
    id: 'reply-1',
    author: 'user',
    body: 'Compare this state',
    createdAt: '2026-12-08T00:00:00.000Z',
    anchor: { type: 'story', itemId: 'item-1', storyId: 'button--default', x: 12, y: 24 },
    sources: [
      { type: 'document', title: 'Design', file: './Button.md', markdown: '# Save', quote: 'Save', start: 0, end: 4 },
    ],
  });
  expect(reply.sources?.[0]?.type).toBe('document');
  expect(reply.anchor?.type).toBe('story');
  expect(commentSourceSchema.safeParse({ type: 'screenshot', dataUrl: 'javascript:alert(1)' }).success).toBe(false);
});

it('numbers threads within each story instance', () => {
  const first: Thread = {
    id: 'a',
    status: 'open',
    createdAt: '2026-12-08T00:00:00.000Z',
    anchor: { type: 'story', itemId: 'one', storyId: 'button--default' },
    messages: [{ id: 'message-a', author: 'user', body: 'Review', createdAt: '2026-12-08T00:00:00.000Z' }],
  };
  const other: Thread = { ...first, id: 'b', anchor: { type: 'story', itemId: 'two', storyId: 'button--default' } };
  const second: Thread = { ...first, id: 'c' };
  expect(new DiscussionNumbering([first, other, second]).number(second)).toBe(2);
  expect(new DiscussionNumbering([first, other, second]).number(other)).toBe(1);
  expect(new TargetEvidence(first.anchor).sources()).toEqual([]);
});

it('binds draft screenshot annotations while preserving existing message identities', () => {
  const reference = new Reference({
    type: 'screenshot',
    asset: {
      id: '1765514718587.png',
      name: 'shot.png',
      mediaType: 'image/png',
      size: 1,
      location: { type: 'remote', url: 'https://images.example/shot.png' },
    },
    width: 100,
    height: 100,
    capturedAt: '2026-12-08T00:00:00.000Z',
    markers: [
      { label: '1.1', threadId: 'draft', messageId: 'draft', x: 1, y: 2 },
      { label: '2.1', threadId: 'existing', messageId: 'existing-message', x: 3, y: 4 },
    ],
  });
  const bound = reference.bind('thread-new', 'message-new');
  expect(bound.type).toBe('screenshot');
  if (bound.type !== 'screenshot') throw new Error('Expected screenshot');
  expect(bound.markers.map(({ threadId, messageId }) => ({ threadId, messageId }))).toEqual([
    { threadId: 'thread-new', messageId: 'message-new' },
    { threadId: 'existing', messageId: 'existing-message' },
  ]);
});
