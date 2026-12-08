import { Collection } from '../domain/collection';
import { Discussion } from '../domain/discussion';
import { collectionIdFromName, createCollectionFile, type CollectionFile } from '../collection-file';
import { StoryfeedbackError } from '../contracts/errors';
import { createHash } from 'node:crypto';
import type { Operation, OperationInput, OperationOutput } from '../contracts/operations';
import type { CollectionRepository, ExecutionContext, PreviewObservations } from './repository';

type Handlers = { [K in Operation]: (input: OperationInput<K>) => Promise<OperationOutput<K>> };

/** Use cases coordinate aggregates and repository transactions. */
export class CollectionCommands {
  readonly handlers: Handlers;

  constructor(
    private readonly repository: CollectionRepository,
    observations: PreviewObservations,
    private readonly context: ExecutionContext,
  ) {
    const change = async <R>(id: string, edit: (collection: Collection) => { collection: Collection; result: R }) =>
      repository.transact(
        id,
        (current) => {
          const changed = edit(Collection.restore(current));
          const collection = changed.collection.toJSON();
          return {
            collection,
            result: changed.result,
            unchanged: JSON.stringify(current) === JSON.stringify(collection),
          };
        },
        context,
      );
    const update = async (id: string, edit: (collection: Collection) => Collection) =>
      (await change(id, (collection) => ({ collection: edit(collection), result: null }))).collection;
    const itemChange = async (id: string, itemId: string, edit: (collection: Collection) => Collection) => {
      const { collection, result } = await change(id, (aggregate) => {
        const next = edit(aggregate);
        return { collection: next, result: next.toJSON().items.find((item) => item.id === itemId)! };
      });
      return { collection, item: result };
    };
    const threadChange = async (id: string, threadId: string, edit: (collection: Collection) => Collection) => {
      const { collection, result } = await change(id, (aggregate) => {
        const next = edit(aggregate);
        return { collection: next, result: next.toJSON().threads.find((thread) => thread.id === threadId)! };
      });
      return { collection, thread: result };
    };

    this.handlers = {
      getAsset: async ({ id }) => {
        const asset = await repository.assets.get(id);
        return { asset, absolutePath: repository.assets.absolutePath(asset) };
      },
      getScreenshot: async ({ collectionId, threadId, messageId, sourceIndex }) => {
        const collection = await repository.read(collectionId);
        const thread = collection.threads.find((entry) => entry.id === threadId);
        const message = messageId ? thread?.messages.find((entry) => entry.id === messageId) : thread?.messages[0];
        const source = message?.sources?.filter((entry) => entry.type === 'screenshot')[sourceIndex];
        if (!source || source.type !== 'screenshot') throw new StoryfeedbackError('NOT_FOUND', 'Screenshot not found');
        return source;
      },
      listThreads: async ({ collectionId, status, author, waitingOn, offset, limit }) => {
        const ids = collectionId ? [collectionId] : (await repository.list()).collections.map((entry) => entry.id);
        const threads: OperationOutput<'listThreads'>['threads'] = [];
        for (const id of ids) {
          let collection: CollectionFile;
          try {
            collection = await repository.read(id);
          } catch (error) {
            if (!collectionId && error instanceof StoryfeedbackError && error.code === 'NOT_FOUND') continue;
            throw error;
          }
          for (const thread of collection.threads) {
            if (status && thread.status !== status) continue;
            if (author && thread.messages[0]!.author !== author) continue;
            if (waitingOn && Discussion.restore(thread).waitingOn !== waitingOn) continue;
            threads.push({ collectionId: id, thread });
          }
        }
        threads.sort(
          (left, right) =>
            left.thread.createdAt.localeCompare(right.thread.createdAt) ||
            left.collectionId.localeCompare(right.collectionId) ||
            left.thread.id.localeCompare(right.thread.id),
        );
        const end = offset + limit;
        return {
          threads: threads.slice(offset, end),
          total: threads.length,
          ...(end < threads.length ? { nextOffset: end } : {}),
        };
      },
      list: () => repository.list(),
      get: ({ id }) => repository.read(id),
      create: (input) => this.create(input),
      delete: ({ id }) => repository.remove(id, context),
      rename: ({ id, name }) => update(id, (collection) => collection.rename(name)),
      update: ({ id, ...edits }) => update(id, (collection) => collection.edit(edits)),
      setDescription: ({ id, description }) => update(id, (collection) => collection.describe(description)),
      setView: ({ id, view, arrange, order }) =>
        update(id, (collection) => (arrange ? collection.arrange(view, order) : collection.setView(view))),
      setViewport: ({ id, viewport, applyToAll }) =>
        update(id, (collection) => collection.setViewport(viewport, applyToAll)),
      addItems: async ({ collectionId, items, index }) => {
        const { collection, result } = await change(collectionId, (aggregate) => {
          const added = aggregate.addInstances(items, index);
          return { collection: added.collection, result: added.items };
        });
        return { collection, items: result };
      },
      removeItem: async ({ collectionId, itemId }) => {
        const { collection, result } = await change(collectionId, (aggregate) => {
          const removed = aggregate.removeInstance(itemId);
          return { collection: removed.collection, result: { item: removed.item, index: removed.index } };
        });
        return { collection, ...result };
      },
      restoreItem: async ({ collectionId, item, index }) => ({
        collection: await update(collectionId, (collection) => collection.addInstances([item], index).collection),
        item,
      }),
      moveItem: ({ collectionId, itemId, index }) =>
        itemChange(collectionId, itemId, (collection) => collection.moveInstance(itemId, index)),
      reorderItems: async ({ collectionId, itemIds }) => ({
        collection: await update(collectionId, (collection) => collection.reorderInstances(itemIds)),
      }),
      setItemNote: ({ collectionId, itemId, note }) =>
        itemChange(collectionId, itemId, (collection) => collection.annotateInstance(itemId, note)),
      setItemViewport: ({ collectionId, itemId, viewport }) =>
        itemChange(collectionId, itemId, (collection) => collection.resizeInstance(itemId, viewport)),
      setItemHeight: ({ collectionId, itemId, height }) =>
        itemChange(collectionId, itemId, (collection) => collection.setInstanceHeight(itemId, height)),
      setItemPositions: async ({ collectionId, positions }) => {
        const wanted = new Map(positions.map(({ itemId, position }) => [itemId, position]));
        const { collection, result } = await change(collectionId, (aggregate) => {
          const next = aggregate.positionInstances(wanted);
          return { collection: next, result: next.toJSON().items.filter((item) => wanted.has(item.id)) };
        });
        return { collection, items: result };
      },
      addThread: async ({ collectionId, thread }) => {
        const { collection, result } = await change(collectionId, (aggregate) => {
          const added = aggregate.discuss(thread.anchor, thread, repository.now());
          return { collection: added.collection, result: added.thread };
        });
        return { collection, thread: result };
      },
      addMessage: async ({ collectionId, threadId, message }) => {
        const { collection, result } = await change(collectionId, (aggregate) => {
          const added = aggregate.append(threadId, message, repository.now());
          return { collection: added.collection, result: { thread: added.thread, message: added.message } };
        });
        return { collection, ...result };
      },
      fillThreadTarget: ({ collectionId, threadId, facts }) =>
        threadChange(collectionId, threadId, (collection) => collection.identifyTarget(threadId, facts)),
      resolveThread: ({ collectionId, threadId }) =>
        threadChange(collectionId, threadId, (collection) => collection.resolve(threadId, repository.now())),
      reopenThread: ({ collectionId, threadId }) =>
        threadChange(collectionId, threadId, (collection) => collection.reopen(threadId)),
      deleteThread: async ({ collectionId, threadId }) => ({
        collection: await update(collectionId, (collection) => collection.deleteDiscussion(threadId)),
      }),
      restoreThread: async ({ collectionId, thread, index }) => ({
        collection: await update(collectionId, (collection) => collection.restoreDiscussion(thread, index)),
        thread,
      }),
      reportThreadMatch: async ({ collectionId, threadId, match }) => {
        observations.reportMatch(collectionId, threadId, match);
        return { match };
      },
      reportViewportOptions: async ({ options }) => {
        observations.reportViewports(options);
        return { count: options.length };
      },
    };
  }

  private async create(input: OperationInput<'create'>): Promise<CollectionFile> {
    const base = input.id ?? (collectionIdFromName(input.name) || 'collection');
    const retryId = this.context.requestId
      ? `collection-${createHash('sha256').update(this.context.requestId).digest('hex').slice(0, 32)}`
      : undefined;
    for (let suffix = 1; suffix < 1000; suffix++) {
      const id = input.id ?? retryId ?? (suffix === 1 ? base : `${base}-${suffix}`);
      const initial = createCollectionFile({ ...input, id, now: this.repository.now() });
      const collection = Collection.restore(initial)
        .addInstances(input.items ?? [])
        .collection.toJSON();
      try {
        return await this.repository.insert(collection, this.context);
      } catch (error) {
        if (
          !(error instanceof StoryfeedbackError) ||
          error.code !== 'ALREADY_EXISTS' ||
          input.id !== undefined ||
          retryId
        )
          throw error;
      }
    }
    throw new StoryfeedbackError('ALREADY_EXISTS', `Too many collections named like "${base}"`);
  }
}
