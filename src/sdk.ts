import { operations, type Operation, type OperationInput, type OperationOutput } from './contracts/operations';
import type { StoryfeedbackTransport, OperationContext } from './application/service';
import { StoryfeedbackError } from './contracts/errors';
import { commandContextSchema } from './contracts/context';
export { operations, contractDocument } from './contracts/operations';
export { StoryfeedbackError, type StoryfeedbackErrorCode } from './contracts/errors';
export type { Operation, OperationInput, OperationOutput } from './contracts/operations';
export type { StoryfeedbackTransport, OperationContext } from './application/service';
export { collectionListingSchema, collectionChangeEventSchema } from './contracts/collections';
export type {
  CollectionSummary,
  CollectionListing,
  InvalidCollection,
  CollectionChangeEvent,
} from './contracts/collections';
export { Discussion } from './domain/discussion';
export { Collection } from './domain/collection';
export { TargetEvidence, DiscussionNumbering, Reference, Annotation } from './domain/evidence';
export { threadSummarySchema, collectionOverviewSchema, collectionDetailsSchema } from './contracts/review';
export type { ThreadSummary, ThreadLocation, CollectionOverview, CollectionDetails } from './contracts/review';
export { AssetReference, assetSchema, type Asset } from './contracts/assets';
export * from './contracts/threads';
export { HttpAssetClient } from './assets-client';
export type { CollectionFile, Thread, Message, Anchor, CommentSource } from './collection-file';

export class StoryfeedbackClient {
  constructor(private readonly transport: StoryfeedbackTransport) {}
  async execute<K extends Operation>(
    operation: K,
    input: OperationInput<K>,
    context?: OperationContext,
  ): Promise<OperationOutput<K>> {
    if (!Object.hasOwn(operations, operation))
      throw new StoryfeedbackError('UNKNOWN_OPERATION', `Unknown operation ${operation}`);
    const parsed = operations[operation].input.safeParse(input);
    const parsedContext = commandContextSchema.safeParse(context ?? {});
    if (!parsed.success || !parsedContext.success)
      throw new StoryfeedbackError(
        'INVALID_INPUT',
        'Invalid operation input or command context',
        [
          ...(!parsed.success ? parsed.error.issues : []),
          ...(!parsedContext.success ? parsedContext.error.issues : []),
        ].map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      );
    const result = await this.transport.execute(operation, parsed.data as OperationInput<K>, parsedContext.data);
    const output = operations[operation].output.safeParse(result);
    if (!output.success)
      throw new StoryfeedbackError(
        'INTERNAL',
        'Operation returned an invalid result',
        output.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      );
    return output.data as OperationOutput<K>;
  }
  collection(id: string): CollectionResource {
    return new CollectionResource(this, id);
  }
  list() {
    return this.execute('list', undefined);
  }
  listDiscussions(input: Partial<OperationInput<'listThreads'>> = {}) {
    return this.execute('listThreads', { offset: 0, limit: 100, ...input });
  }
  create(input: OperationInput<'create'>, context?: OperationContext) {
    return this.execute('create', input, context);
  }
  reportViewportOptions(options: OperationInput<'reportViewportOptions'>['options']) {
    return this.execute('reportViewportOptions', { options });
  }
}

export class CollectionResource {
  constructor(
    private readonly client: StoryfeedbackClient,
    readonly id: string,
  ) {}
  get() {
    return this.client.execute('get', { id: this.id });
  }
  rename(name: string, context?: OperationContext) {
    return this.client.execute('rename', { id: this.id, name }, context);
  }
  update(input: Omit<OperationInput<'update'>, 'id'>, context?: OperationContext) {
    return this.client.execute('update', { ...input, id: this.id }, context);
  }
  describe(description: string | null, context?: OperationContext) {
    return this.client.execute('setDescription', { id: this.id, description }, context);
  }
  setView(input: Omit<OperationInput<'setView'>, 'id'>, context?: OperationContext) {
    return this.client.execute('setView', { ...input, id: this.id }, context);
  }
  setViewport(input: Omit<OperationInput<'setViewport'>, 'id'>, context?: OperationContext) {
    return this.client.execute('setViewport', { ...input, id: this.id }, context);
  }
  delete(context?: OperationContext) {
    return this.client.execute('delete', { id: this.id }, context);
  }
  addInstances(input: Omit<OperationInput<'addItems'>, 'collectionId'>, context?: OperationContext) {
    return this.client.execute('addItems', { ...input, collectionId: this.id }, context);
  }
  restoreInstance(input: Omit<OperationInput<'restoreItem'>, 'collectionId'>, context?: OperationContext) {
    return this.client.execute('restoreItem', { ...input, collectionId: this.id }, context);
  }
  reorderInstances(itemIds: string[], context?: OperationContext) {
    return this.client.execute('reorderItems', { collectionId: this.id, itemIds }, context);
  }
  positionInstances(positions: OperationInput<'setItemPositions'>['positions'], context?: OperationContext) {
    return this.client.execute('setItemPositions', { collectionId: this.id, positions }, context);
  }
  instance(id: string) {
    return new StoryInstanceResource(this.client, this.id, id);
  }
  discuss(thread: OperationInput<'addThread'>['thread'], context?: OperationContext) {
    return this.client.execute('addThread', { collectionId: this.id, thread }, context);
  }
  restoreDiscussion(input: Omit<OperationInput<'restoreThread'>, 'collectionId'>, context?: OperationContext) {
    return this.client.execute('restoreThread', { ...input, collectionId: this.id }, context);
  }
  thread(id: string) {
    return new DiscussionResource(this.client, this.id, id);
  }
}

export class StoryInstanceResource {
  constructor(
    private readonly client: StoryfeedbackClient,
    readonly collectionId: string,
    readonly id: string,
  ) {}
  remove(context?: OperationContext) {
    return this.client.execute('removeItem', { collectionId: this.collectionId, itemId: this.id }, context);
  }
  move(index: number, context?: OperationContext) {
    return this.client.execute('moveItem', { collectionId: this.collectionId, itemId: this.id, index }, context);
  }
  annotate(note: string | null, context?: OperationContext) {
    return this.client.execute('setItemNote', { collectionId: this.collectionId, itemId: this.id, note }, context);
  }
  setViewport(viewport: OperationInput<'setItemViewport'>['viewport'], context?: OperationContext) {
    return this.client.execute(
      'setItemViewport',
      { collectionId: this.collectionId, itemId: this.id, viewport },
      context,
    );
  }
  setHeight(height: number | null, context?: OperationContext) {
    return this.client.execute('setItemHeight', { collectionId: this.collectionId, itemId: this.id, height }, context);
  }
}

export class DiscussionResource {
  constructor(
    private readonly client: StoryfeedbackClient,
    readonly collectionId: string,
    readonly id: string,
  ) {}
  append(message: OperationInput<'addMessage'>['message'], context?: OperationContext) {
    return this.client.execute('addMessage', { collectionId: this.collectionId, threadId: this.id, message }, context);
  }
  resolve(context?: OperationContext) {
    return this.client.execute('resolveThread', { collectionId: this.collectionId, threadId: this.id }, context);
  }
  reopen(context?: OperationContext) {
    return this.client.execute('reopenThread', { collectionId: this.collectionId, threadId: this.id }, context);
  }
  delete(context?: OperationContext) {
    return this.client.execute('deleteThread', { collectionId: this.collectionId, threadId: this.id }, context);
  }
  identifyTarget(facts: OperationInput<'fillThreadTarget'>['facts'], context?: OperationContext) {
    return this.client.execute(
      'fillThreadTarget',
      { collectionId: this.collectionId, threadId: this.id, facts },
      context,
    );
  }
  screenshot(input: Partial<Pick<OperationInput<'getScreenshot'>, 'messageId' | 'sourceIndex'>> = {}) {
    return this.client.execute('getScreenshot', {
      collectionId: this.collectionId,
      threadId: this.id,
      sourceIndex: 0,
      ...input,
    });
  }
  reportMatch(match: OperationInput<'reportThreadMatch'>['match']) {
    return this.client.execute('reportThreadMatch', { collectionId: this.collectionId, threadId: this.id, match });
  }
}

export class HttpTransport implements StoryfeedbackTransport {
  constructor(
    private readonly baseUrl: string,
    private readonly request: typeof fetch = fetch,
  ) {}
  async execute<K extends Operation>(
    operation: K,
    input: OperationInput<K>,
    context?: OperationContext,
  ): Promise<OperationOutput<K>> {
    const response = await this.request(new URL('/storyfeedback/api', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation, input, context }),
    });
    const result = await response.json();
    if (!response.ok) throw new StoryfeedbackError(result.error.code, result.error.message, result.error.details);
    return operations[operation].output.parse(result.result) as OperationOutput<K>;
  }
}
