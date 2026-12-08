import type { IncomingMessage, ServerResponse } from 'node:http';
import { contractDocument, operations, type Operation } from '../contracts/operations';
import { StoryfeedbackService } from '../application/service';
import type { CollectionStore } from './collection-store';
import { originAllowed } from './mcp/http';
import { StoryfeedbackError } from '../contracts/errors';

export function createApiHandler(store: CollectionStore, allowedHost: (host: string) => boolean) {
  const service = new StoryfeedbackService(store, store);
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (!originAllowed(req.headers.origin, allowedHost))
      return send(403, { error: { code: 'FORBIDDEN', message: 'Invalid origin' } });
    if (req.method === 'GET') return send(200, contractDocument());
    if (req.method !== 'POST')
      return send(405, {
        error: { code: 'INVALID_INPUT', message: 'Use GET for the contract or POST for an operation' },
      });
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
      return send(415, { error: { code: 'INVALID_INPUT', message: 'Use application/json' } });
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > 80_000_000) throw new StoryfeedbackError('INVALID_INPUT', 'Request too large');
        chunks.push(buffer);
      }
      const envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope))
        throw new StoryfeedbackError('INVALID_INPUT', 'Expected an operation object');
      const { operation, input, context } = envelope;
      if (!Object.hasOwn(operations, operation))
        return send(400, { error: { code: 'UNKNOWN_OPERATION', message: `Unknown operation ${operation}` } });
      const result = await service.execute(operation as Operation, operation === 'list' ? undefined : input, context);
      send(200, { result });
    } catch (error) {
      const failure =
        error instanceof StoryfeedbackError
          ? error
          : new StoryfeedbackError(
              error instanceof SyntaxError ? 'INVALID_INPUT' : 'INTERNAL',
              error instanceof Error ? error.message : String(error),
            );
      send(
        failure.code === 'NOT_FOUND'
          ? 404
          : failure.code === 'CONFLICT' || failure.code === 'ALREADY_EXISTS'
            ? 409
            : failure.code === 'INTERNAL'
              ? 500
              : 400,
        {
          error: { code: failure.code, message: failure.message, details: failure.errors },
        },
      );
    }
  };
}
