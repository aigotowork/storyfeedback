import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Options } from 'storybook/internal/types';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { StoryfeedbackService } from '../../application/service';
import { getCollectionStore, type CollectionStore } from '../collection-store';
import { registerStoryfeedbackMcp } from './dev-server';
import { Discussion } from '../../domain/discussion';
import { threadDetailResponseSchema, threadMutationResponseSchema } from '../../contracts/threads';

let directory: string;
let store: CollectionStore;
let server: Server;
let url: string;
let threadId: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'storyfeedback-thread-http-'));
  const handlers = new Map<string, (req: IncomingMessage, res: ServerResponse) => unknown>();
  await registerStoryfeedbackMcp(
    { all: (path, handler) => handlers.set(path, handler) },
    { host: '127.0.0.1', presets: { apply: async () => ({}) } } as unknown as Options,
    { dir: directory },
  );
  store = getCollectionStore({ dir: directory });
  const service = new StoryfeedbackService(store, store);
  await service.execute('create', { id: 'review', name: 'Review' });
  const { thread } = await service.execute('addThread', {
    collectionId: 'review',
    thread: { anchor: { type: 'collection' }, author: 'user', body: 'Inspect this thread' },
  });
  threadId = thread.id;
  const handler = handlers.get('/storyfeedback/collections/:collectionId/threads/:threadId')!;
  expect(handler).toBeTypeOf('function');
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname;
    const route = path
      .replace(/\/collections\/[^/]+/, '/collections/:collectionId')
      .replace(/\/threads\/[^/]+/, '/threads/:threadId');
    const matched = handlers.get(route);
    if (matched) void matched(req, res);
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/storyfeedback/collections`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await store.close();
  await rm(directory, { recursive: true, force: true });
});

it('returns complete thread details to clients without an Origin header', async () => {
  const response = await fetch(`${url}/review/threads/${threadId}?details=1`);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('application/json');
  const base = `/storyfeedback/collections/review/threads/${threadId}`;
  expect(await response.json()).toEqual({
    collectionId: 'review',
    thread: Discussion.restore((await store.read('review')).threads[0]!).toView(),
    actions: { reply: `POST ${base}/messages`, resolve: `POST ${base}/resolve`, reopen: `POST ${base}/reopen` },
  });
});

it('supports HEAD without returning a body', async () => {
  const response = await fetch(`${url}/review/threads/${threadId}`, { method: 'HEAD' });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('application/json');
  expect(await response.text()).toBe('');
});

it.each([
  ['review', 'missing'],
  ['missing', 'missing'],
])('returns 404 for %s/%s', async (collectionId, id) => {
  const response = await fetch(`${url}/${collectionId}/threads/${id}`);
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
});

it('returns 405 for writes', async () => {
  const response = await fetch(`${url}/review/threads/${threadId}`, { method: 'POST' });
  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('GET, HEAD');
});

it('accepts arbitrary browser origins without authentication', async () => {
  const response = await fetch(`${url}/review/threads/${threadId}`, {
    headers: { origin: 'https://untrusted.example' },
  });
  expect(response.status).toBe(200);
});

it('lists all threads and filters by status', async () => {
  const response = await fetch(`${url}/review/threads`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ collectionId: 'review', threads: (await store.read('review')).threads });
  const resolved = await fetch(`${url}/review/threads?status=resolved`);
  expect(await resolved.json()).toEqual({ collectionId: 'review', threads: [] });
  const open = await fetch(`${url}/review/threads?status=open`);
  expect((await open.json()).threads).toHaveLength(1);
});

it('creates a thread with agent and collection defaults', async () => {
  const response = await fetch(`${url}/review/threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' },
    body: JSON.stringify({ body: 'New feedback' }),
  });
  expect(response.status).toBe(201);
  const result = await response.json();
  expect(result).toMatchObject({
    collectionId: 'review',
    thread: {
      anchor: { type: 'collection' },
      status: 'open',
      messages: [{ body: 'New feedback', author: 'agent' }],
    },
  });
  expect((await store.read('review')).threads).toContainEqual(result.thread);
});

it.each([
  [
    'application/json',
    JSON.stringify({ body: 'JSON reply', author: 'user', anchor: { type: 'collection' }, sources: [] }),
    'JSON reply',
    'user',
  ],
  ['text/plain; charset=utf-8', '  Plain reply \n', 'Plain reply', 'agent'],
])('appends a %s reply', async (contentType, body, expectedBody, author) => {
  const response = await fetch(`${url}/review/threads/${threadId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': contentType, Origin: 'https://untrusted.example' },
    body,
  });
  expect(response.status).toBe(201);
  const result = await response.json();
  expect(result.message).toMatchObject({ body: expectedBody, author });
  expect(result.thread.messages).toHaveLength(2);
  expect(result.thread.status).toBe('open');
  expect(Discussion.restore((await store.read('review')).threads[0]!).toView()).toEqual(result.thread);
});

it.each([undefined, JSON.stringify({ body: 'Implemented and verified.' })])(
  'resolves with optional reply %s and reopens',
  async (body) => {
    const endpoint = `${url}/review/threads/${threadId}`;
    const response = await fetch(`${endpoint}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    expect(response.status).toBe(200);
    const { thread } = await response.json();
    expect(thread.status).toBe('resolved');
    expect(thread.messages).toHaveLength(body ? 2 : 1);
    if (body) expect(thread.messages[1]).toMatchObject({ author: 'agent', body: 'Implemented and verified.' });
    const reopened = await fetch(`${endpoint}/reopen`, { method: 'POST' });
    expect(reopened.status).toBe(200);
    expect((await reopened.json()).thread.status).toBe('open');
  },
);

it('appends a reply when reopening', async () => {
  const endpoint = `${url}/review/threads/${threadId}`;
  await fetch(`${endpoint}/resolve`, { method: 'POST' });
  const response = await fetch(`${endpoint}/reopen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: 'Needs another pass' }),
  });
  expect(response.status).toBe(200);
  expect((await response.json()).thread).toMatchObject({
    status: 'open',
    messages: [expect.any(Object), expect.objectContaining({ body: 'Needs another pass', author: 'agent' })],
  });
});

it.each([
  ['threads', '{'],
  ['threads', 'null'],
  ['threads', '{}'],
  ['threads', JSON.stringify({ body: 'Feedback', author: 'other' })],
  ['threads', JSON.stringify({ body: 'Feedback', anchor: { type: 'invalid' } })],
  ['threads/THREAD/messages', '{}'],
  ['threads/THREAD/messages', '[]'],
  ['threads/THREAD/resolve', JSON.stringify({ body: 42 })],
])('returns 400 for invalid input to %s: %s', async (path, body) => {
  const response = await fetch(`${url}/review/${path.replace('THREAD', threadId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: 'INVALID_INPUT', message: expect.any(String) } });
});

it('rejects invalid status filters', async () => {
  const response = await fetch(`${url}/review/threads?status=invalid`);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: 'INVALID_INPUT' } });
});

it('projects target evidence and attachments through the REST contracts', async () => {
  const service = new StoryfeedbackService(store, store);
  const target = {
    storyId: 'button--primary',
    title: 'Button',
    importPath: './src/Button.stories.tsx',
    selector: 'button',
    html: '<button />',
    text: '',
    component: { name: 'Button', source: { fileName: '/src/Button.tsx', lineNumber: 12 } },
  };
  const anchor = { type: 'element' as const, itemId: 'item-button', target };
  const asset = await store.assets.put(Buffer.from('png'), 'capture.png', 'image/png');
  const created = await fetch(`${url}/review/threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      anchor,
      body: 'Inspect target',
      sources: [
        { type: 'html', target },
        { type: 'react', name: 'Button', file: './src/Button.tsx' },
        { type: 'code', file: 'src/Button.tsx', line: 12 },
        { type: 'code', file: 'src/Other.tsx', line: 3 },
        { type: 'document', title: 'Spec', markdown: 'Full specification', quote: 'Spec', start: 0, end: 4 },
        { type: 'screenshot', asset, width: 100, height: 80, capturedAt: new Date().toISOString(), markers: [] },
      ],
    }),
  });
  expect(created.status).toBe(201);
  const result = threadMutationResponseSchema.parse(await created.json());
  expect(result.thread.anchor).toMatchObject({ type: 'element', target: { selector: 'button' } });
  expect(result.thread.anchor.type === 'element' && result.thread.anchor.target).not.toHaveProperty('text');
  expect(result.thread.messages[0]).not.toHaveProperty('anchor');
  expect(result.thread.messages[0]!.attachments).toEqual([
    { type: 'code', file: 'src/Other.tsx', line: 3 },
    { type: 'document', title: 'Spec', quote: 'Spec', start: 0, end: 4 },
    {
      type: 'screenshot',
      url: `/storyfeedback/assets/${asset.id}`,
      width: 100,
      height: 80,
      capturedAt: expect.any(String),
      markers: [],
    },
  ]);
  const stored = (await service.execute('get', { id: 'review' })).threads.find(
    (thread) => thread.id === result.thread.id,
  )!;
  expect(stored.messages[0]).not.toHaveProperty('anchor');
  expect(stored.messages[0]!.sources).toHaveLength(6);
  const detail = threadDetailResponseSchema.parse(await (await fetch(`${url}/review/threads/${stored.id}`)).json());
  expect(detail.thread).toEqual(result.thread);
});

it.each(['messages', 'resolve', 'reopen'])('returns 404 and 405 for %s', async (action) => {
  const missing = await fetch(`${url}/review/threads/missing/${action}`, {
    method: 'POST',
    body: JSON.stringify({ body: 'Reply' }),
  });
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  const wrongMethod = await fetch(`${url}/review/threads/${threadId}/${action}`);
  expect(wrongMethod.status).toBe(405);
  expect(wrongMethod.headers.get('allow')).toBe('POST');
});

it('returns 404 for a missing collection and 405 for unsupported list methods', async () => {
  expect((await fetch(`${url}/missing/threads`)).status).toBe(404);
  expect(
    (await fetch(`${url}/missing/threads`, { method: 'POST', body: JSON.stringify({ body: 'Feedback' }) })).status,
  ).toBe(404);
  const response = await fetch(`${url}/review/threads`, { method: 'DELETE' });
  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('GET, POST');
});
