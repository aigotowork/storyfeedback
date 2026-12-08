/**
 * The collection channel: event names and payload types shared by the storage server (preset),
 * the manager and the preview. Safe to import anywhere: no Node APIs and no runtime
 * dependencies beyond `./constants`.
 *
 * It follows the request/response pattern Storybook's own server channel features use
 * (`SAVE_STORY_REQUEST`/`SAVE_STORY_RESPONSE`, `experimental_requestResponse`): the browser emits
 * `COLLECTION_REQUEST` with `{ id, payload }`, the server answers on `COLLECTION_RESPONSE` with
 * `{ id, payload }`, and every client filters responses by `id`. The server also broadcasts
 * `COLLECTION_CHANGED` whenever a collection changes, whoever changed it. Payloads are JSON strings so the
 * transport cannot change them; use `requestCollection` and `onCollectionChanged` rather than raw events.
 */
import type { Channel } from 'storybook/internal/channels';

import type { CommandContext } from './contracts/context';
import { ADDON_ID } from './constants';

/** Browser → server. Payload: `CollectionRequest`. Send with `requestCollection`. */
export const COLLECTION_REQUEST = `${ADDON_ID}/collection-request`;
/** Server → browser. Payload: `CollectionResponse`. */
export const COLLECTION_RESPONSE = `${ADDON_ID}/collection-response`;
/** Server → browser, broadcast on every change. Payload: an encoded `CollectionChangeEvent`; subscribe with `onCollectionChanged`. */
export const COLLECTION_CHANGED = `${ADDON_ID}/collection-changed`;

export type {
  CollectionSummary,
  InvalidCollection,
  CollectionListing,
  CollectionChangeSource,
  CollectionChangeEvent,
} from './contracts/collections';
import type { CollectionChangeEvent } from './contracts/collections';

export type { CollectionOperations } from './contracts/operations';
import type { CollectionOperations } from './contracts/operations';
import { operations } from './contracts/operations';
export type CollectionOperation = keyof CollectionOperations;
export type CollectionOperationArgs<Op extends CollectionOperation> = CollectionOperations[Op]['args'];
export type CollectionOperationResult<Op extends CollectionOperation> = CollectionOperations[Op]['result'];
export const COLLECTION_OPERATIONS = Object.keys(operations) as CollectionOperation[];

/**
 * Why an operation failed.
 * - `NOT_FOUND`: no such collection, story item or thread.
 * - `ALREADY_EXISTS`: `create` with an explicit id that is taken, or a restore of an id that is in the collection.
 * - `INVALID_INPUT`: the arguments are malformed or would produce an invalid collection; `errors` says why.
 * - `INVALID_FILE`: the collection file on disk does not validate; it is left untouched.
 * - `CONFLICT`: the file kept changing under the store; nothing was written.
 * - `UNKNOWN_OPERATION`: the channel received an operation name that is not in `COLLECTION_OPERATIONS`.
 * - `INTERNAL`: an unexpected server error, or a response the helper could not decode.
 */
export type { StoryfeedbackErrorCode as CollectionErrorCode } from './contracts/errors';
import type { StoryfeedbackErrorCode as CollectionErrorCode } from './contracts/errors';

/**
 * What travels on the channel. Everything except the request `id` is a JSON string (see
 * `encodeCollectionMessage`), so the transport's serialiser cannot alter it: Storybook's WebSocket
 * transport (telejson) turns any string that looks like an ISO timestamp into a `Date`, in both
 * directions, and limits nesting depth. A JSON string is opaque to it.
 *
 * Browser → server on `COLLECTION_REQUEST`. `payload` encodes `CollectionRequestBody`.
 */
export interface CollectionRequest {
  id: string;
  payload: string;
}

export interface CollectionRequestBody<Op extends CollectionOperation = CollectionOperation> {
  op: Op;
  args: CollectionOperationArgs<Op>;
  context?: CommandContext;
}

/** Server → browser on `COLLECTION_RESPONSE`. `payload` encodes `CollectionResponseBody`. */
export interface CollectionResponse {
  id: string;
  payload: string;
}

export type CollectionResponseBody<Op extends CollectionOperation = CollectionOperation> =
  | { success: true; result: CollectionOperationResult<Op> }
  | { success: false; error: string; code: CollectionErrorCode; errors?: string[] };

/** Server → browser on `COLLECTION_CHANGED`: an encoded `CollectionChangeEvent`. Decode with `onCollectionChanged`. */
export type CollectionChangedMessage = string;

/** Encodes a channel payload. JSON keeps strings as strings and has no depth limit. */
export function encodeCollectionMessage(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

/** Decodes a channel payload; `undefined` if it is not an encoded payload. */
export function decodeCollectionMessage<T>(data: unknown): T | undefined {
  if (typeof data !== 'string') return undefined;
  try {
    return JSON.parse(data) as T;
  } catch {
    return undefined;
  }
}

/** The part of a Storybook channel this module needs; manager, preview and server channels all fit. */
export type ChannelLike = Pick<Channel, 'emit' | 'on' | 'off'>;

/** Rejection from `requestCollection`: the server's message plus a `code` to branch on. */
export class CollectionRequestError extends Error {
  readonly code: CollectionErrorCode | 'TIMEOUT';
  readonly errors: string[];

  constructor(message: string, code: CollectionErrorCode | 'TIMEOUT', errors: string[] = []) {
    super(message);
    this.name = 'CollectionRequestError';
    this.code = code;
    this.errors = errors;
  }
}

/**
 * Runs a store operation on the server and resolves with its result. Works with the manager channel
 * (`addons.getChannel()` from `storybook/manager-api`) and the preview channel (`addons.getChannel()`
 * from `storybook/preview-api`); mirrors `experimental_requestResponse`, which only exists in the manager.
 */
export function requestCollection<Op extends CollectionOperation>(
  channel: ChannelLike,
  op: Op,
  ...[args, options]: CollectionOperationArgs<Op> extends void
    ? [args?: undefined, options?: { timeout?: number; context?: CollectionRequestBody['context'] }]
    : [args: CollectionOperationArgs<Op>, options?: { timeout?: number; context?: CollectionRequestBody['context'] }]
): Promise<CollectionOperationResult<Op>> {
  const timeout = options?.timeout ?? 5000;
  const body: CollectionRequestBody<Op> = { op, args: args as CollectionOperationArgs<Op>, context: options?.context };
  const request: CollectionRequest = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    payload: encodeCollectionMessage(body),
  };
  return new Promise((resolve, reject) => {
    const onResponse = (response: CollectionResponse) => {
      if (response?.id !== request.id) return;
      clearTimeout(timer);
      channel.off(COLLECTION_RESPONSE, onResponse);
      const decoded = decodeCollectionMessage<CollectionResponseBody<Op>>(response.payload);
      if (!decoded || typeof decoded !== 'object') {
        reject(new CollectionRequestError(`Unreadable response from the collection server (${op})`, 'INTERNAL'));
      } else if (decoded.success) {
        resolve(decoded.result);
      } else {
        reject(new CollectionRequestError(decoded.error, decoded.code, decoded.errors));
      }
    };
    const timer = setTimeout(() => {
      channel.off(COLLECTION_RESPONSE, onResponse);
      reject(new CollectionRequestError(`Timed out waiting for the collection server (${op})`, 'TIMEOUT'));
    }, timeout);
    channel.on(COLLECTION_RESPONSE, onResponse);
    channel.emit(COLLECTION_REQUEST, request);
  });
}

/**
 * Calls `listener` with every `CollectionChangeEvent` the server broadcasts, decoded. Returns a function
 * that unsubscribes. Use this instead of listening to `COLLECTION_CHANGED` directly.
 */
export function onCollectionChanged(
  channel: ChannelLike,
  listener: (event: CollectionChangeEvent) => void,
): () => void {
  const handler = (message: CollectionChangedMessage) => {
    const event = decodeCollectionMessage<CollectionChangeEvent>(message);
    if (event && typeof event === 'object') listener(event);
  };
  channel.on(COLLECTION_CHANGED, handler);
  return () => channel.off(COLLECTION_CHANGED, handler);
}

/**
 * Preview → manager: the collection page's menu asks the manager to open a collection or one of its
 * dialogs (they live in the manager, over the whole window). Payload: an encoded `CollectionUiRequest`;
 * send with `requestCollectionUi`, subscribe with `onCollectionUiRequest`.
 */
export const COLLECTION_UI_REQUEST = `${ADDON_ID}/collection-ui-request`;

export type CollectionUiRequest =
  | { action: 'open'; id: string }
  | { action: 'create' }
  | { action: 'rename'; id: string }
  | { action: 'delete'; id: string }
  | { action: 'add-stories'; id: string };

const UI_ACTIONS: readonly CollectionUiRequest['action'][] = ['open', 'create', 'rename', 'delete', 'add-stories'];

export function requestCollectionUi(channel: ChannelLike, request: CollectionUiRequest): void {
  channel.emit(COLLECTION_UI_REQUEST, encodeCollectionMessage(request));
}

/** Calls `listener` with every well-formed `CollectionUiRequest`; returns a function that unsubscribes. */
export function onCollectionUiRequest(
  channel: ChannelLike,
  listener: (request: CollectionUiRequest) => void,
): () => void {
  const handler = (message: string) => {
    const request = decodeCollectionMessage<CollectionUiRequest>(message);
    if (!request || typeof request !== 'object' || !UI_ACTIONS.includes(request.action)) return;
    if (request.action !== 'create' && typeof request.id !== 'string') return;
    listener(request);
  };
  channel.on(COLLECTION_UI_REQUEST, handler);
  return () => channel.off(COLLECTION_UI_REQUEST, handler);
}
