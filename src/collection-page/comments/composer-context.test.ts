import { describe, expect, it } from 'vitest';
import type { Thread } from '../../collection-file';
import { composerAttachment } from './composer-context';

const thread: Thread = {
  id: 'thread-1',
  status: 'open',
  createdAt: '2026-12-09T00:00:00Z',
  anchor: { type: 'collection' },
  messages: [
    { id: 'message-1', author: 'user', body: 'Fix the spacing.', createdAt: '2026-12-09T00:00:00Z' },
    { id: 'message-2', author: 'agent', body: 'Checking mobile.', createdAt: '2026-12-09T00:01:00Z' },
  ],
};
const url = 'http://localhost:6006/iframe.html?id=storyfeedback-collection-board--collection';

describe('Composer context', () => {
  it('includes concise provenance and the HTTP guide without CLI instructions', () => {
    const result = composerAttachment(thread, 'Board', url);
    expect(result.comment).toContain('Storyfeedback · Thread · open');
    expect(result.comment).toContain('Storyfeedback guide: http://localhost:6006/storyfeedback/usage');
    expect(result.comment).toContain('user: Fix the spacing.');
    expect(result.comment).toContain('agent: Checking mobile.');
  });
  it('only includes the selected message', () => {
    const result = composerAttachment(thread, 'Board', url, thread.messages[1]);
    expect(result.comment).not.toContain('Fix the spacing.');
    expect(result.comment).toContain('Message: message-2');
  });
  it('uses the current Storybook protocol, host and port for the guide', () => {
    const result = composerAttachment(thread, 'Board', 'https://storybook.example.com:7443/iframe.html?id=board');
    expect(result.comment).toContain('Storyfeedback guide: https://storybook.example.com:7443/storyfeedback/usage');
    expect(result.comment).not.toContain('localhost');
    expect(result.comment).not.toContain('6006');
  });
  it('bounds long discussions while keeping the source and guide', () => {
    const long = { ...thread, messages: [{ ...thread.messages[0]!, body: 'x'.repeat(10000) }] };
    const result = composerAttachment(long, 'Board', url);
    expect(result.comment.length).toBeLessThanOrEqual(2000);
    expect(result.comment).toContain('[More at source]');
    expect(result.comment).toContain(url);
  });
  it('adds an attachment as an absolute URL without unrelated materials', () => {
    const asset = {
      id: 'a'.repeat(64),
      name: 'capture.png',
      mediaType: 'image/png',
      size: 100,
      location: { type: 'local' as const, path: `assets/${'a'.repeat(64)}.bin` },
    };
    const source = { type: 'file' as const, asset, name: asset.name, mediaType: asset.mediaType, size: asset.size };
    const result = composerAttachment(thread, 'Board', url, thread.messages[0], source);
    expect(result.images).toEqual([`http://localhost:6006/storyfeedback/assets/${asset.id}`]);
    expect(result.comment).toContain('Storyfeedback · Attachment · open');
    expect(result.comment).not.toContain('Checking mobile.');
  });
});
