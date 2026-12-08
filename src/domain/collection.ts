import {
  collectionFileSchema,
  CollectionEditError,
  createId,
  type CollectionFile,
  type CollectionView,
  type Position,
  type StoryItem,
  type TargetIdentityFacts,
  type Thread,
  type ViewportChoice,
} from '../collection-file';
import { Discussion, type MessageInput } from './discussion';

/** A collection owns its ordered story instances and discussions. */
export class Collection {
  private readonly state: CollectionFile;

  private constructor(state: CollectionFile) {
    this.state = collectionFileSchema.parse(state);
  }

  static restore(state: CollectionFile): Collection {
    return new Collection(state);
  }

  rename(name: string): Collection {
    return Collection.restore({ ...this.state, name });
  }

  edit(edits: {
    name?: string;
    description?: string | null;
    view?: CollectionView;
    arrange?: boolean;
    order?: readonly string[];
    viewport?: ViewportChoice | null;
    applyToAll?: boolean;
  }): Collection {
    let collection = new Collection({
      ...this.state,
      ...(edits.name === undefined ? {} : { name: edits.name }),
    });
    if (edits.description !== undefined) collection = collection.describe(edits.description);
    if (edits.view !== undefined)
      collection = edits.arrange ? collection.arrange(edits.view, edits.order) : collection.setView(edits.view);
    if (edits.viewport !== undefined || edits.applyToAll)
      collection = collection.setViewport(
        edits.viewport === undefined ? (collection.state.viewport ?? null) : edits.viewport,
        edits.applyToAll,
      );
    return collection;
  }

  deleteDiscussion(threadId: string): Collection {
    const index = this.threadIndex(threadId);
    return new Collection({ ...this.state, threads: this.state.threads.toSpliced(index, 1) });
  }

  restoreDiscussion(thread: Thread, index = this.state.threads.length): Collection {
    this.assertAnchor(thread.anchor);
    for (const message of thread.messages) if (message.anchor) this.assertAnchor(message.anchor);
    if (this.state.threads.some((entry) => entry.id === thread.id))
      throw new CollectionEditError(
        'ALREADY_EXISTS',
        `Thread "${thread.id}" is already in collection "${this.state.id}"`,
      );
    return Collection.restore({
      ...this.state,
      threads: this.state.threads.toSpliced(Math.min(index, this.state.threads.length), 0, thread),
    });
  }

  private assertAnchor(anchor: Thread['anchor']): void {
    if (anchor.type === 'collection') return;
    const item = this.state.items.find((entry) => entry.id === anchor.itemId);
    if (!item) return; // Discussion evidence survives removal of a story instance.
    const storyId = anchor.type === 'element' ? anchor.target.storyId : anchor.storyId;
    if (storyId !== item.storyId)
      throw new CollectionEditError(
        'INVALID_INPUT',
        `Anchor story "${storyId}" does not match instance "${item.id}" (${item.storyId})`,
      );
  }

  describe(description: string | null): Collection {
    const state = { ...this.state, description: description?.trim() || undefined };
    if (state.description === undefined) delete state.description;
    return new Collection(state);
  }

  arrange(view: CollectionView, order?: readonly string[]): Collection {
    const known = new Set(this.state.items.map((item) => item.id));
    const ordered = order ? this.reorderInstances(order.filter((id) => known.has(id))).state : this.state;
    return new Collection({
      ...ordered,
      view,
      items: ordered.items.map((item) => {
        const next = { ...item };
        delete next.position;
        return next;
      }),
    });
  }

  setView(view: CollectionView): Collection {
    return new Collection({ ...this.state, view });
  }

  setViewport(viewport: ViewportChoice | null, applyToAll = false): Collection {
    const state = {
      ...this.state,
      viewport: viewport ?? undefined,
      items: applyToAll
        ? this.state.items.map((item) => {
            const next = { ...item };
            delete next.viewport;
            return next;
          })
        : this.state.items,
    };
    if (state.viewport === undefined) delete state.viewport;
    return new Collection(state);
  }

  addInstances(items: readonly (Omit<StoryItem, 'id'> & { id?: string })[], index?: number) {
    const inserted = items.map((item) => ({ ...item, id: item.id ?? createId('item') }));
    const taken = new Set(this.state.items.map((item) => item.id));
    for (const item of inserted) {
      if (taken.has(item.id))
        throw new CollectionEditError('ALREADY_EXISTS', `Story item "${item.id}" is already in the collection`);
      taken.add(item.id);
    }
    const collection = new Collection({
      ...this.state,
      items: this.state.items.toSpliced(this.insertionIndex(index, this.state.items.length), 0, ...inserted),
    });
    return { collection, items: inserted };
  }

  removeInstance(id: string) {
    const index = this.instanceIndex(id);
    return {
      collection: new Collection({ ...this.state, items: this.state.items.toSpliced(index, 1) }),
      item: structuredClone(this.state.items[index]!),
      index,
    };
  }

  moveInstance(id: string, index: number): Collection {
    const from = this.instanceIndex(id);
    const item = this.state.items[from]!;
    const rest = this.state.items.toSpliced(from, 1);
    return new Collection({ ...this.state, items: rest.toSpliced(this.insertionIndex(index, rest.length), 0, item) });
  }

  reorderInstances(ids: readonly string[]): Collection {
    const listed = [...new Set(ids)].map((id) => this.state.items[this.instanceIndex(id)]!);
    const selected = new Set(ids);
    return new Collection({
      ...this.state,
      items: [...listed, ...this.state.items.filter((item) => !selected.has(item.id))],
    });
  }

  annotateInstance(id: string, note: string | null): Collection {
    const index = this.instanceIndex(id);
    const item = { ...this.state.items[index]!, note: note?.trim() || undefined };
    if (item.note === undefined) delete item.note;
    return new Collection({ ...this.state, items: this.state.items.with(index, item) });
  }

  resizeInstance(id: string, viewport: ViewportChoice | null): Collection {
    const index = this.instanceIndex(id);
    const item = { ...this.state.items[index]!, viewport: viewport ?? undefined };
    if (item.viewport === undefined) delete item.viewport;
    return new Collection({ ...this.state, items: this.state.items.with(index, item) });
  }

  setInstanceHeight(id: string, height: number | null): Collection {
    const index = this.instanceIndex(id);
    const item = { ...this.state.items[index]!, height: height ?? undefined };
    if (item.height === undefined) delete item.height;
    return Collection.restore({ ...this.state, items: this.state.items.with(index, item) });
  }

  positionInstances(positions: ReadonlyMap<string, Position | null>): Collection {
    for (const id of positions.keys()) this.instanceIndex(id);
    return new Collection({
      ...this.state,
      items: this.state.items.map((item) => {
        if (!positions.has(item.id)) return item;
        const next = { ...item, position: positions.get(item.id) ?? undefined };
        if (next.position === undefined) delete next.position;
        return next;
      }),
    });
  }

  discuss(anchor: Thread['anchor'], input: MessageInput, at: Date) {
    this.assertAnchor(anchor);
    if (input.anchor) this.assertAnchor(input.anchor);
    const thread = Discussion.start(anchor, input, at).toJSON();
    return { collection: new Collection({ ...this.state, threads: [...this.state.threads, thread] }), thread };
  }

  append(threadId: string, input: MessageInput, at: Date) {
    if (input.anchor) this.assertAnchor(input.anchor);
    const index = this.threadIndex(threadId);
    const added = Discussion.restore(this.state.threads[index]!).append(input, at);
    const thread = added.discussion.toJSON();
    return { collection: this.replaceThread(index, thread), thread, message: added.message };
  }

  resolve(threadId: string, at: Date): Collection {
    const index = this.threadIndex(threadId);
    return this.replaceThread(index, Discussion.restore(this.state.threads[index]!).resolve(at).toJSON());
  }

  reopen(threadId: string): Collection {
    const index = this.threadIndex(threadId);
    return this.replaceThread(index, Discussion.restore(this.state.threads[index]!).reopen().toJSON());
  }

  identifyTarget(threadId: string, facts: TargetIdentityFacts): Collection {
    const index = this.threadIndex(threadId);
    return this.replaceThread(index, Discussion.restore(this.state.threads[index]!).identifyTarget(facts).toJSON());
  }

  toJSON(): CollectionFile {
    return structuredClone(this.state);
  }

  private threadIndex(id: string): number {
    const index = this.state.threads.findIndex((thread) => thread.id === id);
    if (index < 0) throw new CollectionEditError('NOT_FOUND', `No thread "${id}" in collection "${this.state.id}"`);
    return index;
  }

  private instanceIndex(id: string): number {
    const index = this.state.items.findIndex((item) => item.id === id);
    if (index < 0) throw new CollectionEditError('NOT_FOUND', `No story item "${id}" in collection "${this.state.id}"`);
    return index;
  }

  private insertionIndex(index: number | undefined, length: number): number {
    if (index === undefined || !Number.isFinite(index)) return length;
    return Math.max(0, Math.min(Math.trunc(index), length));
  }

  private replaceThread(index: number, thread: Thread): Collection {
    return new Collection({ ...this.state, threads: this.state.threads.with(index, thread) });
  }
}
