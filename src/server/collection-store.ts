import { type FSWatcher, watch as watchDirectory } from 'node:fs';
import { link, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { RuntimeObservations } from '../application/observations';
import { FileAssetRepository } from './assets';
import { AssetReference } from '../contracts/assets';
import type {
  CollectionRepository,
  CollectionChange,
  ExecutionContext,
  PreviewObservations,
} from '../application/repository';
import { StoryfeedbackError } from '../contracts/errors';
import {
  type CollectionFile,
  isCollectionId,
  parseCollectionFile,
  serializeCollectionFile,
  type ThreadMatch,
  validateCollectionFile,
} from '../collection-file';
import type { ViewportOption } from '../viewports';
import type { CollectionChangeEvent, CollectionListing } from '../contracts/collections';

export interface CollectionStore extends CollectionRepository, PreviewObservations {
  readonly dir: string;
  subscribe(listener: (event: CollectionChangeEvent) => void): () => void;
  watch(): Promise<void>;
  close(): Promise<void>;
}

interface CollectionStoreOptions {
  dir: string;
  now?: () => Date;
  watchDebounceMs?: number;
  beforeCommit?: (collectionId: string) => Promise<void> | void;
}

export class CollectionStoreError extends StoryfeedbackError {}
const stores = new Map<string, CollectionStore>();
const collectionLocks = new Map<string, Promise<unknown>>();
const isCollectionFileName = (file: string) => file.endsWith('.json') && !file.startsWith('.');

export function getCollectionStore(options: CollectionStoreOptions): CollectionStore {
  const dir = resolve(options.dir);
  let store = stores.get(dir);
  if (!store) {
    store = createCollectionStore({ ...options, dir });
    stores.set(dir, store);
  }
  return store;
}

/** JSON persistence and preview observations; domain edits are supplied by the application. */
export function createCollectionStore(options: CollectionStoreOptions): CollectionStore {
  return new JsonCollectionRepository(options);
}

class JsonCollectionRepository implements CollectionStore {
  readonly assets: FileAssetRepository;
  readonly dir: string;
  private readonly listeners = new Set<(event: CollectionChangeEvent) => void>();
  private readonly known = new Map<string, string | null>();
  private readonly observations = new RuntimeObservations();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private watcher: FSWatcher | undefined;

  constructor(private readonly options: CollectionStoreOptions) {
    this.dir = resolve(options.dir);
    this.assets = new FileAssetRepository(this.dir);
  }

  now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private pathOf(id: string): string {
    if (!isCollectionId(id))
      throw new CollectionStoreError('NOT_FOUND', `No collection "${id}": collection ids are lowercase slugs`);
    return join(this.dir, `${id}.json`);
  }

  private withLock<T>(id: string, task: () => Promise<T>): Promise<T> {
    const key = this.pathOf(id);
    const previous = collectionLocks.get(key) ?? Promise.resolve();
    const run = previous.then(task, task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    collectionLocks.set(key, settled);
    void settled.then(() => {
      if (collectionLocks.get(key) === settled) collectionLocks.delete(key);
    });
    return run;
  }

  private async readText(id: string): Promise<string | null> {
    try {
      return await readFile(this.pathOf(id), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private parseFor(id: string, text: string) {
    const result = parseCollectionFile(text);
    if (result.ok && result.collection.id !== id)
      return {
        ok: false as const,
        errors: [`id: "${result.collection.id}" does not match the file name "${id}.json"`],
      };
    return result;
  }

  private async load(id: string) {
    const text = await this.readText(id);
    if (text === null) throw new CollectionStoreError('NOT_FOUND', `No collection "${id}"`);
    const result = this.parseFor(id, text);
    if (!result.ok)
      throw new CollectionStoreError(
        'INVALID_FILE',
        `Collection file ${id}.json is invalid and was not changed`,
        result.errors,
      );
    return { text, collection: result.collection };
  }

  async read(id: string): Promise<CollectionFile> {
    return (await this.load(id)).collection;
  }

  private async assertAssets(collection: CollectionFile): Promise<void> {
    const assets = collection.threads.flatMap((thread) =>
      thread.messages.flatMap((message) =>
        (message.sources ?? []).flatMap((source) =>
          source.type === 'file' || source.type === 'screenshot' ? [source.asset] : [],
        ),
      ),
    );
    for (const asset of assets) {
      if (asset.location.type === 'remote') continue;
      const stored = await this.assets.get(asset.id);
      if (!new AssetReference(asset).matches(stored))
        throw new StoryfeedbackError('INVALID_INPUT', 'Asset metadata does not match its stored resource');
    }
  }

  async list(): Promise<CollectionListing> {
    let files: string[];
    try {
      files = await readdir(this.dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { collections: [], invalid: [] };
      throw error;
    }
    const listing: CollectionListing = { collections: [], invalid: [] };
    for (const file of files.filter(isCollectionFileName).sort()) {
      const id = file.slice(0, -5);
      if (!isCollectionId(id)) {
        listing.invalid.push({
          id,
          file,
          errors: [`file name: "${id}" is not a collection id (a lowercase slug such as "design-review")`],
        });
        continue;
      }
      const text = await this.readText(id);
      if (text === null) continue;
      const result = this.parseFor(id, text);
      if (!result.ok) {
        listing.invalid.push({ id, file, errors: result.errors });
        continue;
      }
      const collection = result.collection;
      listing.collections.push({
        id,
        name: collection.name,
        createdAt: collection.createdAt,
        updatedAt: collection.updatedAt,
        view: collection.view,
        itemCount: collection.items.length,
        threadCount: collection.threads.length,
        openThreadCount: collection.threads.filter((thread) => thread.status === 'open').length,
      });
    }
    listing.collections.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return listing;
  }

  private async writeAtomic(id: string, text: string, exclusive = false): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const temp = join(this.dir, `.${id}.json.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
    await writeFile(temp, text, 'utf8');
    try {
      if (exclusive) {
        await link(temp, this.pathOf(id));
        // Give the published file its own inode so macOS reports later unlink events.
        await this.writeAtomic(id, text);
      } else await rename(temp, this.pathOf(id));
    } finally {
      await rm(temp, { force: true });
    }
  }

  async insert(collection: CollectionFile, context: ExecutionContext): Promise<CollectionFile> {
    return this.withLock(collection.id, async () => {
      if (context.expectedRevision !== undefined)
        throw new StoryfeedbackError('INVALID_INPUT', 'Creation does not accept an existing revision');
      const receiptKey = context.requestId ? `request:${context.requestId}` : undefined;
      if (receiptKey) {
        const files = await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return [] as string[];
          throw error;
        });
        for (const file of files.filter(
          (name) =>
            name.startsWith(`.deleted-${createHash('sha256').update(collection.id).digest('hex')}-`) &&
            name.endsWith('.json'),
        )) {
          const deleted = parseCollectionFile(await readFile(join(this.dir, file), 'utf8'));
          if (!deleted.ok) throw new StoryfeedbackError('INVALID_FILE', 'Invalid deletion receipt', deleted.errors);
          const receipt = deleted.collection.receipts[receiptKey];
          if (receipt) {
            if (receipt.fingerprint !== context.fingerprint)
              throw new StoryfeedbackError('CONFLICT', 'Request ID was already used for a different command');
            return deleted.collection;
          }
        }
        const text = await this.readText(collection.id);
        if (text !== null) {
          const current = (await this.load(collection.id)).collection;
          const receipt = current.receipts[receiptKey];
          if (receipt) {
            if (receipt.fingerprint !== context.fingerprint)
              throw new StoryfeedbackError('CONFLICT', 'Request ID was already used for a different command');
            return current;
          }
        }
        collection = {
          ...collection,
          receipts: {
            ...collection.receipts,
            [receiptKey]: { fingerprint: context.fingerprint, result: null },
          },
        };
      }
      await this.assertAssets(collection);
      const text = serializeCollectionFile(collection);
      try {
        await this.writeAtomic(collection.id, text, true);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST')
          throw new CollectionStoreError('ALREADY_EXISTS', `A collection with id "${collection.id}" already exists`);
        throw error;
      }
      this.known.set(collection.id, text);
      this.emit({ type: 'changed', id: collection.id, collection, source: 'store' });
      return collection;
    });
  }

  async remove(id: string, context: ExecutionContext): Promise<{ id: string }> {
    return this.withLock(id, async () => {
      const receiptPrefix = context.requestId
        ? `.deleted-${createHash('sha256').update(id).digest('hex')}-${createHash('sha256').update(context.requestId).digest('hex')}-`
        : undefined;
      const receiptName = receiptPrefix
        ? `${receiptPrefix}${createHash('sha256').update(context.fingerprint).digest('hex')}.json`
        : undefined;
      const tombstone = receiptName ? join(this.dir, receiptName) : undefined;
      if (tombstone) {
        const files = await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return [] as string[];
          throw error;
        });
        const receipt = files.find((file) => file.startsWith(receiptPrefix!) && file.endsWith('.json'));
        if (receipt && receipt !== receiptName)
          throw new StoryfeedbackError('CONFLICT', 'Request ID was already used for a different command');
        if (receipt) return { id };
      }
      if (context?.expectedRevision !== undefined) {
        const { collection } = await this.load(id);
        this.checkRevision(collection, context);
      }
      try {
        if (tombstone) {
          // The source file is the durable deletion receipt: rename is the commit point.
          const { collection } = await this.load(id);
          const key = `request:${context.requestId}`;
          const existing = collection.receipts[key];
          if (existing && existing.fingerprint !== context.fingerprint)
            throw new StoryfeedbackError('CONFLICT', 'Request ID was already used for a different command');
          await rename(this.pathOf(id), tombstone);
        } else await rm(this.pathOf(id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
          throw new CollectionStoreError('NOT_FOUND', `No collection "${id}"`);
        throw error;
      }
      this.known.set(id, null);
      this.emit({ type: 'deleted', id, source: 'store' });
      return { id };
    });
  }

  private checkRevision(collection: CollectionFile, context: ExecutionContext): void {
    const revision = context.expectedRevision;
    if (revision !== undefined && revision !== collection.revision)
      throw new CollectionStoreError('CONFLICT', `Expected revision ${revision}, found ${collection.revision}`);
  }

  async transact<R>(
    id: string,
    change: (collection: CollectionFile) => CollectionChange<R>,
    context: ExecutionContext,
  ): Promise<{ collection: CollectionFile; result: R }> {
    return this.withLock(id, async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { text, collection } = await this.load(id);
        const receiptKey = context?.requestId ? `request:${context.requestId}` : undefined;
        const receipt =
          receiptKey && Object.hasOwn(collection.receipts, receiptKey) ? collection.receipts[receiptKey] : undefined;
        if (receipt) {
          if (receipt.fingerprint !== context?.fingerprint)
            throw new CollectionStoreError('CONFLICT', 'Request ID was already used for a different command');
          return { collection, result: receipt.result as R };
        }
        this.checkRevision(collection, context);
        const changed = change(structuredClone(collection));
        if (changed.unchanged && !receiptKey) return { collection, result: changed.result };
        const receipts = { ...collection.receipts };
        if (receiptKey) receipts[receiptKey] = { fingerprint: context!.fingerprint!, result: changed.result };
        const next = validateCollectionFile({
          ...changed.collection,
          receipts,
          revision: collection.revision + 1,
          updatedAt: this.now().toISOString(),
        });
        if (!next.ok)
          throw new CollectionStoreError('INVALID_INPUT', 'The change would make the collection invalid', next.errors);
        await this.assertAssets(next.collection);
        const nextText = serializeCollectionFile(next.collection);
        await this.options.beforeCommit?.(id);
        if ((await this.readText(id)) !== text) continue;
        await this.writeAtomic(id, nextText);
        this.known.set(id, nextText);
        this.emit({ type: 'changed', id, collection: next.collection, source: 'store' });
        return { collection: next.collection, result: changed.result };
      }
      throw new CollectionStoreError('CONFLICT', `Collection "${id}" kept changing on disk; nothing was written`);
    });
  }

  reportMatch(collectionId: string, threadId: string, match: ThreadMatch): void {
    this.observations.reportMatch(collectionId, threadId, match);
  }
  threadMatch(collectionId: string, threadId: string): ThreadMatch | undefined {
    return this.observations.threadMatch(collectionId, threadId);
  }
  reportViewports(options: ViewportOption[]): void {
    this.observations.reportViewports(options);
  }
  viewportOptions() {
    return this.observations.viewportOptions();
  }
  subscribe(listener: (event: CollectionChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit(event: CollectionChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(structuredClone(event));
      } catch (error) {
        console.error('[addon-storyfeedback] collection change listener failed', error);
      }
    }
  }
  private async checkFile(id: string): Promise<void> {
    const text = await this.readText(id);
    if (text === this.known.get(id)) return;
    this.known.set(id, text);
    if (text === null) {
      this.emit({ type: 'deleted', id, source: 'external' });
      return;
    }
    const result = this.parseFor(id, text);
    this.emit(
      result.ok
        ? { type: 'changed', id, collection: result.collection, source: 'external' }
        : { type: 'invalid', id, errors: result.errors, source: 'external' },
    );
  }
  private scheduleCheck(id: string): void {
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        void this.withLock(id, () => this.checkFile(id)).catch((error) =>
          console.error(`[addon-storyfeedback] could not read collection file ${id}.json`, error),
        );
      }, this.options.watchDebounceMs ?? 30),
    );
  }
  private async scheduleAll(): Promise<void> {
    const ids = new Set(this.known.keys());
    for (const file of await readdir(this.dir)) {
      const id = file.slice(0, -5);
      if (isCollectionFileName(file) && isCollectionId(id)) ids.add(id);
    }
    ids.forEach((id) => this.scheduleCheck(id));
  }
  async watch(): Promise<void> {
    if (this.watcher) return;
    await mkdir(this.dir, { recursive: true });
    for (const file of await readdir(this.dir)) {
      if (!isCollectionFileName(file)) continue;
      const id = file.slice(0, -5);
      if (isCollectionId(id) && !this.known.has(id)) this.known.set(id, await this.readText(id));
    }
    this.watcher = watchDirectory(this.dir, (_event, file) => {
      if (file === null)
        void this.scheduleAll().catch((error) =>
          console.error('[addon-storyfeedback] could not scan collection directory', error),
        );
      else if (isCollectionFileName(file.toString()) && isCollectionId(file.toString().slice(0, -5)))
        this.scheduleCheck(file.toString().slice(0, -5));
    });
    this.watcher.on('error', (error) =>
      console.error('[addon-storyfeedback] collection directory watcher failed', error),
    );
  }
  async close(): Promise<void> {
    this.watcher?.close();
    this.watcher = undefined;
    this.timers.forEach(clearTimeout);
    this.timers.clear();
  }
}
