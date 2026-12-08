import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiHandler } from './api';
import { createAssetHandler } from './asset-http';
import { createCollectionStore, type CollectionStore } from './collection-store';
import { StoryfeedbackClient, HttpTransport } from '../sdk';
import { operations } from '../contracts/operations';
import { collectionChangeEventSchema } from '../contracts/collections';
import { HttpAssetClient } from '../assets-client';

describe('HTTP operation contract', () => {
  let directory: string;
  let store: CollectionStore;
  let server: Server;
  let url: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'storyfeedback-api-'));
    store = createCollectionStore({ dir: directory });
    const allowed = (host: string) => host.startsWith('127.0.0.1:');
    const api = createApiHandler(store, allowed);
    const assets = createAssetHandler(store.assets, allowed);
    server = createServer((request, response) =>
      request.url?.startsWith('/storyfeedback/assets') ? assets(request, response) : api(request, response),
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    url = `http://127.0.0.1:${address.port}`;
  });
  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await store.close();
    await rm(directory, { recursive: true, force: true });
  });
  it('publishes schemas for every operation', async () => {
    const response = await fetch(`${url}/storyfeedback/api`);
    const contract = await response.json();
    expect(Object.keys(contract.operations)).toEqual(Object.keys(operations));
    expect(contract.contextSchema.additionalProperties).toBe(false);
    expect(contract.changeEventSchema).toBeDefined();
  });
  it('uploads binary files and resolves portable references and absolute paths through the SDK', async () => {
    const bytes = new Blob(['Design notes'], { type: 'text/plain' });
    const asset = await new HttpAssetClient(url).upload(bytes, '设计 notes.txt', 'text/plain');
    const client = new StoryfeedbackClient(new HttpTransport(url));
    const resolved = await client.execute('getAsset', { id: asset.id });
    expect(resolved.asset).toEqual(asset);
    expect(resolved.absolutePath).toBe(join(directory, 'assets', `${asset.id}.bin`));
    const response = await fetch(`${url}/storyfeedback/assets/${asset.id}`);
    expect(response.headers.get('content-type')).toBe('text/plain');
    expect(await response.text()).toBe('Design notes');
    expect((await fetch(`${url}/storyfeedback/assets/invalid`)).status).toBe(404);
    const forbidden = await fetch(`${url}/storyfeedback/assets`, {
      method: 'POST',
      headers: { origin: 'https://untrusted.example' },
      body: bytes,
    });
    expect(forbidden.status).toBe(403);
  });
  it('executes SDK resources through the HTTP boundary and preserves uniform messages', async () => {
    const client = new StoryfeedbackClient(new HttpTransport(url));
    await client.execute('create', { id: 'review', name: 'Review' });
    const collection = client.collection('review');
    const { thread } = await collection.discuss({ anchor: { type: 'collection' }, author: 'user', body: 'Question' });
    await collection.thread(thread.id).append({ author: 'agent', body: 'Answer' });
    expect((await collection.get()).threads[0]?.messages.map((message) => message.body)).toEqual([
      'Question',
      'Answer',
    ]);
    expect(await client.listDiscussions({ collectionId: 'review', waitingOn: 'user' })).toMatchObject({
      total: 1,
      threads: [{ collectionId: 'review', thread: { id: thread.id } }],
    });
    const screenshot = {
      type: 'screenshot' as const,
      asset: await store.assets.put(Buffer.from('hello'), 'screenshot.png', 'image/png'),
      width: 100,
      height: 80,
      capturedAt: '2026-12-08T00:00:00.000Z',
      markers: [],
    };
    const appended = await collection
      .thread(thread.id)
      .append({ author: 'user', body: 'Screenshot', sources: [screenshot] });
    expect(await collection.thread(thread.id).screenshot({ messageId: appended.message.id })).toEqual(screenshot);
    await expect(collection.thread(thread.id).screenshot({ sourceIndex: 10 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
  it('rejects non-JSON cross-origin forms', async () => {
    const response = await fetch(`${url}/storyfeedback/api`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    });
    expect(response.status).toBe(415);
  });

  it('supports revision checks and persistent retries through resource methods', async () => {
    const client = new StoryfeedbackClient(new HttpTransport(url));
    const created = await client.create({ id: 'review', name: 'Review' });
    const collection = client.collection(created.id);
    const input = { items: [{ storyId: 'button--primary' }] };
    const context = { expectedRevision: created.revision, requestId: 'add-primary' };
    const added = await collection.addInstances(input, context);
    const replay = await collection.addInstances(input, context);
    expect(replay.items).toEqual(added.items);
    expect(replay.collection.items).toHaveLength(1);
    const instance = collection.instance(added.items[0]!.id);
    await instance.setHeight(240, { expectedRevision: added.collection.revision });
    await expect(instance.annotate('Stale', { expectedRevision: added.collection.revision })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const removed = await instance.remove();
    await collection.restoreInstance({ item: removed.item, index: removed.index });
    expect((await collection.get()).items[0]).toMatchObject({ id: instance.id, height: 240 });
  });

  it('validates repository notifications against the public change-event contract', async () => {
    const events: unknown[] = [];
    const unsubscribe = store.subscribe((event) => events.push(event));
    const client = new StoryfeedbackClient(new HttpTransport(url));
    await client.create({ id: 'events', name: 'Events' });
    await client.collection('events').rename('Updated');
    await client.collection('events').delete();
    unsubscribe();
    expect(events.map((event) => collectionChangeEventSchema.parse(event).type)).toEqual([
      'changed',
      'changed',
      'deleted',
    ]);
  });

  it('rejects unknown operations and invalid context before sending an SDK request', async () => {
    const execute = vi.fn();
    const client = new StoryfeedbackClient({ execute });
    await expect(client.execute('toString' as never, undefined as never)).rejects.toMatchObject({
      code: 'UNKNOWN_OPERATION',
    });
    await expect(client.collection('review').rename('Review', { expectedRevision: -1 })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('validates SDK responses from custom transports against the operation contract', async () => {
    const execute = vi.fn().mockResolvedValue({ id: 'review', schemaVersion: 3 });
    const client = new StoryfeedbackClient({ execute });
    await expect(client.collection('review').get()).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('preserves Unicode when JSON bytes arrive across chunk boundaries', async () => {
    const body = Buffer.from(JSON.stringify({ operation: 'create', input: { id: 'unicode', name: '反馈插件' } }));
    const { request } = await import('node:http');
    const response = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request(
        `${url}/storyfeedback/api`,
        { method: 'POST', headers: { 'content-type': 'application/json' } },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () => resolve({ status: res.statusCode!, body: text }));
        },
      );
      req.on('error', reject);
      for (const byte of body) req.write(Buffer.from([byte]));
      req.end();
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body).result.name).toBe('反馈插件');
  });
});
