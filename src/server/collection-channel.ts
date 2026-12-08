import { StoryfeedbackService } from '../application/service';
/**
 * Connects a collection store to Storybook's server channel: answers `COLLECTION_REQUEST`s and broadcasts
 * `COLLECTION_CHANGED` for every change the store sees. Node only. Payloads are encoded JSON strings
 * (see `encodeCollectionMessage` in `../channel`).
 */
import {
  COLLECTION_CHANGED,
  COLLECTION_OPERATIONS,
  COLLECTION_REQUEST,
  COLLECTION_RESPONSE,
  type CollectionChangedMessage,
  type CollectionOperation,
  type CollectionRequest,
  type CollectionRequestBody,
  type CollectionResponse,
  type CollectionResponseBody,
  type ChannelLike,
  decodeCollectionMessage,
  encodeCollectionMessage,
} from '../channel';
import { type CollectionStore } from './collection-store';
import { StoryfeedbackError } from '../contracts/errors';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Registers the handlers; returns a function that removes them. */
export function registerCollectionChannel(channel: ChannelLike, store: CollectionStore): () => void {
  const service = new StoryfeedbackService(store, store);
  const onRequest = async (request: CollectionRequest) => {
    const id = request?.id;
    if (typeof id !== 'string') return;
    const respond = (body: CollectionResponseBody) => {
      const response: CollectionResponse = { id, payload: encodeCollectionMessage(body) };
      channel.emit(COLLECTION_RESPONSE, response);
    };
    const body = decodeCollectionMessage<Partial<CollectionRequestBody>>(request.payload);
    if (!isPlainObject(body)) {
      respond({ success: false, error: 'Malformed collection request', code: 'INVALID_INPUT' });
      return;
    }
    const { op, args, context } = body;
    if (!COLLECTION_OPERATIONS.includes(op as CollectionOperation)) {
      respond({ success: false, error: `Unknown collection operation "${String(op)}"`, code: 'UNKNOWN_OPERATION' });
      return;
    }
    const operation = op as CollectionOperation;
    if (operation !== 'list' && !isPlainObject(args)) {
      respond({
        success: false,
        error: `Invalid arguments for "${operation}": expected an object`,
        code: 'INVALID_INPUT',
        errors: [
          `args: expected an object, received ${args === null ? 'null' : Array.isArray(args) ? 'an array' : typeof args}`,
        ],
      });
      return;
    }
    try {
      const result = await service.execute(operation, args as never, context);
      respond({ success: true, result } as CollectionResponseBody);
    } catch (error) {
      if (error instanceof StoryfeedbackError) {
        respond({ success: false, error: error.message, code: error.code, errors: error.errors });
      } else {
        console.error(`[addon-storyfeedback] collection operation "${operation}" failed`, error);
        respond({ success: false, error: (error as Error)?.message ?? String(error), code: 'INTERNAL' });
      }
    }
  };

  channel.on(COLLECTION_REQUEST, onRequest);
  const unsubscribe = store.subscribe((event) => {
    const message: CollectionChangedMessage = encodeCollectionMessage(event);
    channel.emit(COLLECTION_CHANGED, message);
  });
  return () => {
    channel.off(COLLECTION_REQUEST, onRequest);
    unsubscribe();
  };
}
