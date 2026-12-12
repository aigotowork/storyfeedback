import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { StoryfeedbackService } from '../application/service';
import { threadStatusSchema } from '../collection-file';
import { StoryfeedbackError } from '../contracts/errors';
import {
  createThreadRequestSchema,
  replyThreadRequestSchema,
  transitionThreadRequestSchema,
  threadListResponseSchema,
  threadDetailResponseSchema,
  threadMutationResponseSchema,
} from '../contracts/threads';
import { Discussion } from '../domain/discussion';

interface ThreadHttpApp {
  all(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): unknown;
}

/** Local REST resources share the service's domain transitions and repository locks. */
export class ThreadHttpController {
  constructor(private readonly service: StoryfeedbackService) {}

  register(app: ThreadHttpApp): void {
    const path = '/storyfeedback/collections/:collectionId/threads';
    for (const suffix of ['', '/:threadId', '/:threadId/messages', '/:threadId/resolve', '/:threadId/reopen'])
      app.all(`${path}${suffix}`, (req, res) => this.handle(req, res));
  }

  private async readBody(req: IncomingMessage, plainText: boolean): Promise<unknown> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > 80_000_000) throw new StoryfeedbackError('INVALID_INPUT', 'Request too large');
      chunks.push(bytes);
    }
    const text = Buffer.concat(chunks).toString('utf8').trim();
    if (!text) return {};
    if (plainText && /^text\/plain(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return { body: text };
    return JSON.parse(text);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value, null, 2));
    };
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const path = url.pathname.replace(/\/$/, '').split('/');
      const collectionId = decodeURIComponent(path[3] ?? '');
      const threadId = decodeURIComponent(path[5] ?? '');
      const action = path[6];
      const methods = action ? ['POST'] : threadId ? ['GET', 'HEAD'] : ['GET', 'POST'];
      if (!methods.includes(req.method ?? '')) {
        res.setHeader('Allow', methods.join(', '));
        send(405, { error: { code: 'INVALID_INPUT', message: `Use ${methods.join(' or ')}` } });
        return;
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        const collection = await this.service.execute('get', { id: collectionId });
        if (!threadId) {
          const status = url.searchParams.get('status');
          if (status !== null) threadStatusSchema.parse(status);
          send(
            200,
            threadListResponseSchema.parse({
              collectionId,
              threads: collection.threads
                .filter((thread) => !status || thread.status === status)
                .map((thread) => Discussion.restore(thread).toView()),
            }),
          );
          return;
        }
        const thread = collection.threads.find((entry) => entry.id === threadId);
        if (!thread) throw new StoryfeedbackError('NOT_FOUND', `No thread "${threadId}"`);
        const base = `/storyfeedback/collections/${encodeURIComponent(collectionId)}/threads/${encodeURIComponent(threadId)}`;
        send(
          200,
          threadDetailResponseSchema.parse({
            collectionId,
            thread: Discussion.restore(thread).toView(),
            actions: {
              reply: `POST ${base}/messages`,
              resolve: `POST ${base}/resolve`,
              reopen: `POST ${base}/reopen`,
            },
          }),
        );
        return;
      }
      const body = await this.readBody(req, action === 'messages');
      if (!threadId) {
        const { thread } = await this.service.execute('addThread', {
          collectionId,
          thread: createThreadRequestSchema.parse(body),
        });
        send(201, threadMutationResponseSchema.parse({ collectionId, thread: Discussion.restore(thread).toView() }));
        return;
      }
      if (action === 'messages') {
        const result = await this.service.execute('addMessage', {
          collectionId,
          threadId,
          message: replyThreadRequestSchema.parse(body),
        });
        const thread = Discussion.restore(result.thread).toView();
        send(
          201,
          threadMutationResponseSchema.parse({
            collectionId,
            thread,
            message: thread.messages.find((message) => message.id === result.message.id),
          }),
        );
        return;
      }
      const transition = transitionThreadRequestSchema.parse(body);
      if (transition.body)
        await this.service.execute('addMessage', {
          collectionId,
          threadId,
          message: { author: transition.author, body: transition.body },
        });
      const { thread } = await this.service.execute(action === 'resolve' ? 'resolveThread' : 'reopenThread', {
        collectionId,
        threadId,
      });
      send(200, threadMutationResponseSchema.parse({ collectionId, thread: Discussion.restore(thread).toView() }));
    } catch (error) {
      const code =
        error instanceof StoryfeedbackError
          ? error.code
          : error instanceof SyntaxError || error instanceof URIError || error instanceof z.ZodError
            ? 'INVALID_INPUT'
            : 'INTERNAL';
      send(
        code === 'NOT_FOUND'
          ? 404
          : code === 'INTERNAL'
            ? 500
            : code === 'CONFLICT' || code === 'ALREADY_EXISTS'
              ? 409
              : 400,
        { error: { code, message: error instanceof Error ? error.message : String(error) } },
      );
    }
  }
}
