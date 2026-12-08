import { z } from 'zod';
import { STORYFEEDBACK_ERROR_CODES } from './errors';
import { commandContextSchema } from './context';
import { assetSchema, assetIdSchema } from './assets';
import { collectionListingSchema, collectionChangeEventSchema } from './collections';
import {
  anchorSchema,
  authorSchema,
  ID_PATTERN,
  collectionFileSchema,
  screenshotSourceSchema,
  collectionNameSchema,
  collectionDescriptionSchema,
  itemNoteSchema,
  collectionViewSchema,
  messageSchema,
  messageInputSchema,
  positionSchema,
  storyItemSchema,
  targetIdentitySchema,
  threadMatchSchema,
  threadSchema,
  threadStatusSchema,
  viewportChoiceSchema,
} from '../collection-file';

const id = z.string().min(1).max(100).regex(ID_PATTERN);
const collectionId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const index = z.number().int().nonnegative().optional();
const message = messageInputSchema;
const threadInput = message.extend({ anchor: anchorSchema });
const collection = collectionFileSchema;
const withThread = z.object({ collection, thread: threadSchema });
const withItem = z.object({ collection, item: storyItemSchema });
const viewportOption = z.object({
  key: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  width: z.number().int().positive().max(100000),
  height: z.number().int().positive().max(100000).optional(),
  type: z.string().max(50).optional(),
});

function operation<I extends z.ZodType, O extends z.ZodType>(
  description: string,
  input: I,
  output: O,
  effect: 'read' | 'write' | 'delete' = 'write',
  persistence: 'collection' | 'transient' = 'collection',
) {
  return { description, input, output, effect, persistence } as const;
}

/** The runtime contract is the sole definition of public operation inputs and outputs. */
export const operations = {
  getAsset: operation(
    'Resolve an asset reference and its local absolute path.',
    z.object({ id: assetIdSchema }),
    z.object({ asset: assetSchema, absolutePath: z.string().optional() }),
    'read',
  ),
  list: operation('List collections and invalid collection files.', z.void(), collectionListingSchema, 'read'),
  get: operation('Read a collection by its stable ID.', z.object({ id: z.string() }), collection, 'read'),
  getScreenshot: operation(
    'Read one message screenshot, including its stable annotation references.',
    z.object({
      collectionId,
      threadId: id,
      messageId: id.optional(),
      sourceIndex: z.number().int().nonnegative().default(0),
    }),
    screenshotSourceSchema,
    'read',
  ),
  listThreads: operation(
    'List discussions with shared status, author and waiting-on filters and offset pagination.',
    z.object({
      collectionId: collectionId.optional(),
      status: threadStatusSchema.optional(),
      author: authorSchema.optional(),
      waitingOn: authorSchema.optional(),
      offset: z.number().int().nonnegative().default(0),
      limit: z.number().int().min(1).max(1000).default(100),
    }),
    z.object({
      threads: z.array(z.object({ collectionId, thread: threadSchema })),
      total: z.number().int().nonnegative(),
      nextOffset: z.number().int().nonnegative().optional(),
    }),
    'read',
  ),
  create: operation(
    'Create a named collection.',
    z.object({
      name: collectionNameSchema,
      id: collectionId.optional(),
      description: collectionDescriptionSchema.optional(),
      view: collectionViewSchema.optional(),
      viewport: viewportChoiceSchema.optional(),
      items: z
        .array(storyItemSchema.omit({ id: true }).strict())
        .max(1000)
        .optional(),
    }),
    collection,
  ),
  rename: operation(
    'Rename a collection without changing its identity.',
    z.object({ id: collectionId, name: collectionNameSchema }),
    collection,
  ),
  update: operation(
    'Edit collection metadata, arrangement and viewport in one atomic command.',
    z
      .object({
        id: collectionId,
        name: collectionNameSchema.optional(),
        description: collectionDescriptionSchema.or(z.string().trim().length(0)).nullable().optional(),
        view: collectionViewSchema.optional(),
        arrange: z.boolean().optional(),
        order: z.array(id).optional(),
        viewport: viewportChoiceSchema.nullable().optional(),
        applyToAll: z.boolean().optional(),
      })
      .refine(
        (input) =>
          input.name !== undefined ||
          input.description !== undefined ||
          input.view !== undefined ||
          input.viewport !== undefined ||
          input.applyToAll === true,
        'Give at least one collection edit',
      ),
    collection,
  ),
  setDescription: operation(
    'Set or remove the collection description.',
    z.object({ id: collectionId, description: collectionDescriptionSchema.or(z.string().trim().length(0)).nullable() }),
    collection,
  ),
  setView: operation(
    'Set the arrangement; optionally arrange all story instances.',
    z.object({
      id: collectionId,
      view: collectionViewSchema,
      arrange: z.boolean().optional(),
      order: z.array(id).optional(),
    }),
    collection,
  ),
  setViewport: operation(
    'Set the collection viewport; optionally clear instance overrides.',
    z.object({ id: collectionId, viewport: viewportChoiceSchema.nullable(), applyToAll: z.boolean().optional() }),
    collection,
  ),
  delete: operation(
    'Delete a collection and its persistent review state.',
    z.object({ id: collectionId }),
    z.object({ id }),
    'delete',
  ),
  addItems: operation(
    'Add ordered story instances to a collection.',
    z.object({
      collectionId,
      items: z
        .array(storyItemSchema.omit({ id: true }).strict())
        .min(1)
        .max(1000),
      index,
    }),
    z.object({ collection, items: z.array(storyItemSchema) }),
  ),
  removeItem: operation(
    'Remove a story instance while retaining discussions.',
    z.object({ collectionId, itemId: id }),
    withItem.extend({ index: z.number() }),
    'delete',
  ),
  restoreItem: operation(
    'Restore a removed story instance with its identity.',
    z.object({ collectionId, item: storyItemSchema, index }),
    withItem,
  ),
  moveItem: operation(
    'Move a story instance within collection order.',
    z.object({ collectionId, itemId: id, index: z.number().int().nonnegative() }),
    withItem,
  ),
  reorderItems: operation(
    'Reorder story instances atomically.',
    z.object({ collectionId, itemIds: z.array(id).min(1).max(1000) }),
    z.object({ collection }),
  ),
  setItemNote: operation(
    'Set or remove a story instance note.',
    z.object({ collectionId, itemId: id, note: itemNoteSchema.or(z.string().trim().length(0)).nullable() }),
    withItem,
  ),
  setItemViewport: operation(
    'Set or reset a story instance viewport.',
    z.object({ collectionId, itemId: id, viewport: viewportChoiceSchema.nullable() }),
    withItem,
  ),
  setItemHeight: operation(
    'Set or reset a story instance frame height.',
    z.object({ collectionId, itemId: id, height: z.number().int().min(40).max(10000).nullable() }),
    withItem,
  ),
  setItemPositions: operation(
    'Place story instances in canvas coordinates atomically.',
    z.object({
      collectionId,
      positions: z
        .array(z.object({ itemId: id, position: positionSchema.nullable() }))
        .min(1)
        .max(1000),
    }),
    z.object({ collection, items: z.array(storyItemSchema) }),
  ),
  addThread: operation(
    'Start a discussion with its first message and precise target.',
    z.object({ collectionId, thread: threadInput }),
    withThread,
  ),
  addMessage: operation(
    'Append a message without changing discussion status.',
    z.object({ collectionId, threadId: id, message }),
    withThread.extend({ message: messageSchema }),
  ),
  fillThreadTarget: operation(
    'Complete a selector-only target with observed DOM identity.',
    z.object({ collectionId, threadId: id, facts: targetIdentitySchema }),
    withThread,
  ),
  reportThreadMatch: operation(
    'Report the current runtime resolution of a target.',
    z.object({ collectionId, threadId: id, match: threadMatchSchema }),
    z.object({ match: threadMatchSchema }),
    'write',
    'transient',
  ),
  resolveThread: operation(
    'Resolve a discussion; repeated resolution preserves the timestamp.',
    z.object({ collectionId, threadId: id }),
    withThread,
  ),
  reopenThread: operation('Reopen a resolved discussion.', z.object({ collectionId, threadId: id }), withThread),
  deleteThread: operation(
    'Delete a discussion and its messages.',
    z.object({ collectionId, threadId: id }),
    z.object({ collection }),
    'delete',
  ),
  restoreThread: operation(
    'Restore a removed discussion with all message identities.',
    z.object({ collectionId, thread: threadSchema, index }),
    withThread,
  ),
  reportViewportOptions: operation(
    'Report Storybook runtime viewport capabilities.',
    z.object({ options: z.array(viewportOption).max(500) }),
    z.object({ count: z.number() }),
    'write',
    'transient',
  ),
} as const;

export type Operation = keyof typeof operations;
export type OperationInput<K extends Operation> = z.infer<(typeof operations)[K]['input']>;
export type OperationOutput<K extends Operation> = z.infer<(typeof operations)[K]['output']>;
export type CollectionOperations = { [K in Operation]: { args: OperationInput<K>; result: OperationOutput<K> } };

export const contractDocument = () => ({
  version: 1,
  concepts: {
    collection: 'A canvas of story instances and discussions.',
    storyInstance: 'One placement of a Storybook story.',
    thread: 'A targeted discussion with an ordered nonempty message list.',
    message: 'One authored contribution with optional references and attachments.',
  },
  errors: STORYFEEDBACK_ERROR_CODES,
  context: {
    expectedRevision: 'Optional nonnegative revision precondition for a mutation of an existing collection.',
    requestId: 'Optional persistent retry identity for a collection command.',
  },
  contextSchema: z.toJSONSchema(commandContextSchema),
  changeEventSchema: z.toJSONSchema(collectionChangeEventSchema),
  operations: Object.fromEntries(
    Object.entries(operations).map(([name, definition]) => [
      name,
      {
        description: definition.description,
        effect: definition.effect,
        persistence: definition.persistence,
        readOnly: definition.effect === 'read',
        retry:
          definition.persistence === 'transient'
            ? 'No persisted retry receipt'
            : definition.effect === 'read'
              ? 'Read-only'
              : 'Persistent receipt when context.requestId is supplied',
        input:
          definition.input instanceof z.ZodVoid
            ? { type: 'object', properties: {} }
            : z.toJSONSchema(definition.input, { unrepresentable: 'any' }),
        output: z.toJSONSchema(definition.output, { unrepresentable: 'any' }),
      },
    ]),
  ),
});
