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
  it('prioritizes feedback and concise provenance without repeating target evidence', () => {
    const result = composerAttachment(thread, 'Board', url);
    expect(result.comment).toContain('Storyfeedback · Thread · open');
    expect(result.comment).not.toContain('Guide:');
    expect(result.comment).toContain('user: Fix the spacing.');
    expect(result.comment).toContain('agent: Checking mobile.');
    expect(result.comment.indexOf('Feedback:')).toBeLessThan(result.comment.indexOf('Story:'));
    expect(result.comment).not.toContain('Storyfeedback guide:');
    expect(result.comment).toContain(`Story: ${url}`);
  });
  it('only includes the selected message', () => {
    const result = composerAttachment(thread, 'Board', url, thread.messages[1]);
    expect(result.comment).not.toContain('Fix the spacing.');
    expect(result.comment).toContain('Message: message-2');
  });
  it('links full thread details using an explicit collection id or either Storybook URL form', () => {
    const detailed = 'Detailed: curl -fsS "http://localhost:6006/storyfeedback/collections/board/threads/thread-1"';
    expect(composerAttachment(thread, 'Board', url).comment).toContain(detailed);
    expect(
      composerAttachment(
        thread,
        'Board',
        'http://localhost:6006/?path=/story/storyfeedback-collection-board--collection',
      ).comment,
    ).toContain(detailed);
    expect(composerAttachment(thread, 'Board', url, undefined, undefined, 'explicit id').comment).toContain(
      '/collections/explicit%20id/threads/thread-1',
    );
    expect(composerAttachment(thread, 'Board', 'http://localhost:6006/?id=button--default').comment).not.toContain(
      'Detailed:',
    );
  });
  it('uses the current Storybook protocol, host and port for the guide', () => {
    const result = composerAttachment(thread, 'Board', 'https://storybook.example.com:7443/iframe.html?id=board');
    expect(result.comment).not.toContain('Guide:');
    expect(result.comment).not.toContain('localhost');
    expect(result.comment).not.toContain('6006');
  });
  it('bounds long discussions while keeping the source and guide', () => {
    const long = { ...thread, messages: [{ ...thread.messages[0]!, body: 'x'.repeat(10000) }] };
    const result = composerAttachment(long, 'Board', url);
    expect(result.comment.length).toBeLessThanOrEqual(2000);
    expect(result.comment).toContain('[More at source]');
    expect(result.comment).toContain(`Story: ${url}`);
  });
  it('adds an attachment as an absolute URL without unrelated materials', () => {
    const asset = {
      id: '1765514718587.png',
      name: 'capture.png',
      mediaType: 'image/png',
      size: 100,
      location: { type: 'local' as const, path: 'assets/1765514718587.png' },
    };
    const source = { type: 'file' as const, asset, name: asset.name, mediaType: asset.mediaType, size: asset.size };
    const result = composerAttachment(thread, 'Board', url, thread.messages[0], source);
    expect(result.images).toEqual([`http://localhost:6006/storyfeedback/assets/${asset.id}`]);
    expect(result.comment).toContain('Storyfeedback · Attachment · open');
    expect(result.comment).not.toContain('Checking mobile.');
  });

  it('bounds oversized context metadata as well as feedback', () => {
    const result = composerAttachment(thread, 'Board', url, thread.messages[0], {
      type: 'document',
      title: 'Design',
      file: './Design.md',
      markdown: 'x'.repeat(10000),
      quote: 'x'.repeat(10000),
      start: 0,
      end: 10000,
    });
    expect(result.comment.length).toBeLessThanOrEqual(2000);
    expect(result.comment).toContain('Storyfeedback · Attachment · open');
    expect(result.comment).toContain('Thread: thread-1 · Message: message-1');
    expect(result.comment).toContain('[More at source]');
    expect(result.comment).toContain('/collections/board/threads/thread-1');
    expect(result.comment).toContain(`Story: ${url}`);
  });

  it('includes React source, state and a single normalized code location', () => {
    const elementThread: Thread = {
      ...thread,
      anchor: {
        type: 'element',
        itemId: 'item-1',
        target: {
          storyId: 'toolbar--default',
          title: 'Toolbar',
          importPath: './Toolbar.stories.tsx',
          selector: 'button[aria-label="设置"]',
          html: '<button aria-label="设置">',
          text: '',
          role: 'button',
          name: '设置',
          component: {
            name: 'Control',
            tree: ['Toolbar', 'Control'],
            source: { fileName: './Toolbar.tsx', lineNumber: 20, columnNumber: 3 },
            usage: { fileName: '/Toolbar.tsx', lineNumber: 50, columnNumber: 4 },
          },
          snapshot: {
            url,
            viewport: { width: 480, height: 824 },
            state: { 'aria-pressed': false },
            usage: { fileName: '/Toolbar.tsx', lineNumber: 50, columnNumber: 4 },
          },
        },
      },
      messages: [{ ...thread.messages[0]!, sources: [{ type: 'react', name: 'Control', file: './Toolbar.tsx' }] }],
    };
    const result = composerAttachment(elementThread, 'button “设置” in Toolbar', url);
    expect(result.comment).toContain('Component: Control · Toolbar.tsx:20:3');
    expect(result.comment).toContain('State: aria-pressed=false');
    expect(result.comment).toContain('Source: Toolbar.tsx:50:4');
    expect(result.comment.match(/Toolbar\.tsx:50:4/g)).toHaveLength(1);
    expect(result.comment).toContain('Component Tree: Toolbar > Control');
    expect(result.comment).not.toContain('Source: Toolbar.tsx:20:3');
    if (elementThread.anchor.type !== 'element') throw new Error('Expected element anchor');
    elementThread.anchor.target.component!.source = { fileName: './Toolbar.tsx' };
    elementThread.anchor.target.snapshot!.usage = { fileName: '/Toolbar.tsx', lineNumber: 77, columnNumber: 21 };
    const withoutDefinitionLine = composerAttachment(elementThread, 'Toolbar', url).comment;
    expect(withoutDefinitionLine).toContain('Source: Toolbar.tsx:77:21, Toolbar.tsx:50:4');
    elementThread.anchor.target.component!.source = { fileName: './Toolbar.tsx', lineNumber: 50, columnNumber: 4 };
    expect(composerAttachment(elementThread, 'Toolbar', url).comment).toContain('Source: Toolbar.tsx:77:21\n');
    expect(result.comment).not.toContain('Selector:');
    expect(result.comment).toContain('Target: button “设置” in Toolbar');
    expect(result.comment).not.toContain('importPath');
  });

  it('summarizes a heading target once and labels its screenshot attachment', () => {
    const asset = {
      id: '1765514718588.png',
      name: 'screenshot.png',
      mediaType: 'image/png',
      size: 100,
      location: { type: 'local' as const, path: 'assets/1765514718588.png' },
    };
    const headingThread: Thread = {
      ...thread,
      anchor: {
        type: 'element',
        itemId: 'item-heading',
        target: {
          storyId: 'toolbar--default',
          title: 'Toolbar lifecycle',
          importPath: './Toolbar.stories.tsx',
          selector: 'h1',
          html: '<h1>发布清单</h1>',
          text: '发布清单',
          role: 'heading',
          name: '发布清单',
          component: {
            name: 'SampleHostPage',
            source: { fileName: './SampleHostPage.tsx' },
            usage: { fileName: '/ToolbarHarness.tsx', lineNumber: 80, columnNumber: 21 },
          },
          snapshot: {
            url: 'http://localhost:6006/iframe.html?id=toolbar--default&viewMode=story',
            viewport: { width: 480, height: 738 },
            state: {},
            usage: { fileName: '/SampleHostPage.tsx', lineNumber: 16, columnNumber: 25 },
          },
        },
      },
      messages: [
        {
          ...thread.messages[0]!,
          sources: [
            {
              type: 'html',
              target: {
                storyId: 'toolbar--default',
                title: 'Toolbar lifecycle',
                importPath: './Toolbar.stories.tsx',
                selector: 'h1',
                html: '<h1>发布清单</h1>',
                text: '发布清单',
                role: 'heading',
                name: '发布清单',
              },
            },
            { type: 'code', file: './Toolbar.stories.tsx' },
            { type: 'code', file: '/SampleHostPage.tsx', line: 16, column: 25 },
            { type: 'react', name: 'SampleHostPage', file: './SampleHostPage.tsx' },
            { type: 'code', file: './SampleHostPage.tsx' },
            { type: 'code', file: '/ToolbarHarness.tsx', line: 80, column: 21 },
            { type: 'screenshot', asset, width: 480, height: 738, capturedAt: '2026-12-09T00:00:00Z', markers: [] },
          ],
        },
      ],
    };
    const result = composerAttachment(headingThread, 'heading “发布清单” in Toolbar lifecycle', url);
    expect(result.comment).toContain('Target: heading “发布清单” in Toolbar lifecycle');
    expect(result.comment).not.toContain('Selector:');
    expect(result.comment).toContain('Component: SampleHostPage');
    expect(result.comment).toContain('Source: SampleHostPage.tsx:16:25, ToolbarHarness.tsx:80:21');
    expect(result.comment).toContain('Screenshot: http://localhost:6006/storyfeedback/assets/');
    expect(result.comment).not.toContain('Page:');
    expect(result.comment).not.toContain('Guide:');
  });
});
