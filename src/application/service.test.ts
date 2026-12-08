import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCollectionStore, type CollectionStore } from '../server/collection-store';
import { StoryfeedbackService } from './service';

describe('application command boundary', () => {
  let directory: string;
  let repository: CollectionStore;
  let service: StoryfeedbackService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'storyfeedback-contract-'));
    repository = createCollectionStore({ dir: directory });
    service = new StoryfeedbackService(repository, repository);
    await service.execute('create', { id: 'review', name: 'Review' });
  });

  afterEach(async () => {
    await repository.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('rejects stale concurrent writes without losing the winning change', async () => {
    const results = await Promise.allSettled([
      service.execute('rename', { id: 'review', name: 'First' }, { expectedRevision: 0 }),
      service.execute('rename', { id: 'review', name: 'Second' }, { expectedRevision: 0 }),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(results[1]).toMatchObject({ reason: { code: 'CONFLICT' } });
    expect(await service.execute('get', { id: 'review' })).toMatchObject({ name: 'First', revision: 1 });
  });

  it('paginates discussions after applying shared waiting-on filters', async () => {
    for (const body of ['First', 'Second', 'Third']) {
      await service.execute('addThread', {
        collectionId: 'review',
        thread: { anchor: { type: 'collection' }, author: 'user', body },
      });
    }
    const page = await service.execute('listThreads', { waitingOn: 'agent', offset: 0, limit: 2 });
    expect(page.total).toBe(3);
    expect(page.threads).toHaveLength(2);
    expect(page.nextOffset).toBe(2);
    const last = await service.execute('listThreads', { waitingOn: 'agent', offset: page.nextOffset!, limit: 2 });
    expect(last.threads).toHaveLength(1);
    expect(last.nextOffset).toBeUndefined();
    expect(new Set([...page.threads, ...last.threads].map((entry) => entry.thread.id)).size).toBe(3);
    expect((await service.execute('listThreads', { waitingOn: 'user', offset: 0, limit: 2 })).total).toBe(0);
  });

  it('creates the initial story instances in the same commit and notification', async () => {
    const events: unknown[] = [];
    const unsubscribe = repository.subscribe((event) => events.push(event));
    const collection = await service.execute('create', {
      id: 'initial',
      name: 'Initial stories',
      items: [{ storyId: 'button--primary', note: 'Compare spacing' }, { storyId: 'button--secondary' }],
    });
    unsubscribe();
    expect(collection.items.map((item) => item.storyId)).toEqual(['button--primary', 'button--secondary']);
    expect(collection.revision).toBe(0);
    expect(events).toEqual([{ type: 'changed', id: 'initial', collection, source: 'store' }]);
    expect(await service.execute('get', { id: 'initial' })).toEqual(collection);
  });

  it('retries creation and deletion after restarting without another notification', async () => {
    const input = { name: 'Retry creation', items: [{ storyId: 'button--primary' }] };
    const context = { requestId: 'create-once' };
    const first = await service.execute('create', input, context);
    const other = createCollectionStore({ dir: directory });
    const restarted = new StoryfeedbackService(other, other);
    const events: unknown[] = [];
    other.subscribe((event) => events.push(event));
    expect(await restarted.execute('create', input, context)).toEqual(first);
    await expect(restarted.execute('create', { ...input, name: 'Different name' }, context)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(events).toHaveLength(0);
    await restarted.execute('delete', { id: first.id }, { requestId: 'delete-once', expectedRevision: first.revision });
    expect(
      await service.execute('delete', { id: first.id }, { requestId: 'delete-once', expectedRevision: first.revision }),
    ).toEqual({ id: first.id });
    expect(events).toHaveLength(1);
    expect((await service.execute('create', input, context)).id).toBe(first.id);
    await expect(service.execute('get', { id: first.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await service.execute('list', undefined)).collections.map((collection) => collection.id)).toEqual([
      'review',
    ]);
    const replacement = await service.execute('create', { id: first.id, name: 'Replacement' });
    await service.execute('delete', { id: first.id }, { requestId: 'delete-once', expectedRevision: first.revision });
    expect(await service.execute('get', { id: first.id })).toEqual(replacement);
    expect(
      await service.execute('delete', { id: first.id }, { requestId: 'delete-once', expectedRevision: 99 }),
    ).toEqual({ id: first.id });
    await other.close();
  });

  it('serializes writes from separate repositories for the same directory', async () => {
    const other = createCollectionStore({ dir: directory });
    const second = new StoryfeedbackService(other, other);
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        (index % 2 === 0 ? service : second).execute('addThread', {
          collectionId: 'review',
          thread: { anchor: { type: 'collection' }, author: 'agent', body: `Message ${index}` },
        }),
      ),
    );
    const collection = await service.execute('get', { id: 'review' });
    expect(collection.threads).toHaveLength(12);
    expect(collection.revision).toBe(12);
    await other.close();
  });

  it('replays an append after a repository restart without duplicating the message', async () => {
    const { thread } = await service.execute('addThread', {
      collectionId: 'review',
      thread: { anchor: { type: 'collection' }, author: 'user', body: 'Question' },
    });
    const input = {
      collectionId: 'review',
      threadId: thread.id,
      message: { author: 'agent' as const, body: 'Answer' },
    };
    const context = { requestId: 'answer-1', expectedRevision: 1 };
    const first = await service.execute('addMessage', input, context);
    const restartedRepository = createCollectionStore({ dir: directory });
    const restarted = new StoryfeedbackService(restartedRepository, restartedRepository);
    const replay = await restarted.execute('addMessage', input, context);
    expect(replay).toEqual(first);
    expect(replay.thread.messages).toHaveLength(2);
    await expect(
      restarted.execute('addMessage', { ...input, message: { author: 'agent', body: 'Different' } }, context),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('records successful no-op requests so a retry cannot overwrite later work', async () => {
    await service.execute('rename', { id: 'review', name: 'Review' }, { requestId: 'rename-1' });
    await service.execute('rename', { id: 'review', name: 'Later' });
    await service.execute('rename', { id: 'review', name: 'Review' }, { requestId: 'rename-1' });
    expect(await service.execute('get', { id: 'review' })).toMatchObject({ name: 'Later' });
  });

  it('rejects inherited object names as unknown operations', async () => {
    await expect(service.execute('toString' as never, undefined as never)).rejects.toMatchObject({
      code: 'UNKNOWN_OPERATION',
    });
  });

  it('preserves the receiver of object-oriented repository methods', async () => {
    const collection = await service.execute('get', { id: 'review' });
    class Repository {
      readonly collection = collection;
      async read() {
        return this.collection;
      }
    }
    const adapter = Object.assign(Object.create(repository), new Repository());
    adapter.read = Repository.prototype.read;
    expect(await new StoryfeedbackService(adapter, repository).execute('get', { id: 'review' })).toEqual(collection);
  });

  it('checks the revision before deleting a collection', async () => {
    await service.execute('rename', { id: 'review', name: 'Updated' });
    await expect(service.execute('delete', { id: 'review' }, { expectedRevision: 0 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await service.execute('get', { id: 'review' })).toMatchObject({ name: 'Updated' });
  });

  it('commits a compound collection edit once and rejects the entire invalid edit', async () => {
    const events: unknown[] = [];
    const unsubscribe = repository.subscribe((event) => events.push(event));
    const edited = await service.execute('update', {
      id: 'review',
      name: 'Complete review',
      description: 'One command',
      view: 'rows',
      viewport: { width: 390 },
    });
    expect(edited).toMatchObject({
      revision: 1,
      name: 'Complete review',
      description: 'One command',
      view: 'rows',
      viewport: { width: 390 },
    });
    expect(events).toHaveLength(1);
    await expect(
      service.execute('update', { id: 'review', name: 'Partial write', description: 'x'.repeat(2001) }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await service.execute('get', { id: 'review' })).toEqual(edited);
    expect(events).toHaveLength(1);
    unsubscribe();
  });

  it('rejects anchors whose story conflicts with their existing instance', async () => {
    const { items } = await service.execute('addItems', {
      collectionId: 'review',
      items: [{ storyId: 'button--primary' }],
    });
    const before = await service.execute('get', { id: 'review' });
    await expect(
      service.execute('addThread', {
        collectionId: 'review',
        thread: {
          author: 'agent',
          body: 'Wrong story',
          anchor: { type: 'story', itemId: items[0]!.id, storyId: 'header--default' },
        },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await service.execute('get', { id: 'review' })).toEqual(before);
  });

  it('persists request identities that coincide with Object prototype properties', async () => {
    const input = {
      collectionId: 'review',
      thread: { anchor: { type: 'collection' as const }, author: 'user' as const, body: 'Question' },
    };
    const first = await service.execute('addThread', input, { requestId: '__proto__' });
    const replay = await service.execute('addThread', input, { requestId: '__proto__' });
    expect(replay.thread.id).toBe(first.thread.id);
    expect(replay.collection.threads).toHaveLength(1);
  });

  it('treats reordered snapshot state keys as the same retry input', async () => {
    const input = {
      collectionId: 'review',
      thread: {
        author: 'user' as const,
        body: 'Question',
        anchor: {
          type: 'element' as const,
          itemId: 'item-example',
          target: {
            storyId: 'button--primary',
            title: 'Button',
            importPath: './Button.stories.tsx',
            selector: 'button',
            html: '<button>Save</button>',
            text: 'Save',
            snapshot: {
              url: 'http://localhost/iframe.html',
              viewport: { width: 480, height: 320 },
              state: { disabled: false, 'aria-expanded': 'true' },
            },
          },
        },
      },
    };
    const first = await service.execute('addThread', input, { requestId: 'ordered-input' });
    input.thread.anchor.target.snapshot.state = { 'aria-expanded': 'true', disabled: false };
    const replay = await service.execute('addThread', input, { requestId: 'ordered-input' });
    expect(replay.thread.id).toBe(first.thread.id);
  });
});
