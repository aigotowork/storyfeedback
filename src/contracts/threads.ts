import { z } from 'zod';
import {
  anchorSchema,
  authorSchema,
  elementAnchorSchema,
  messageInputSchema,
  messageSchema,
  threadStatusSchema,
} from '../collection-file';

export const threadActionsSchema = z.object({ reply: z.string(), resolve: z.string(), reopen: z.string() });
export const threadAttachmentSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('screenshot'),
    url: z.string(),
    width: z.number(),
    height: z.number(),
    capturedAt: z.string(),
    markers: z.array(
      z.object({ label: z.string(), threadId: z.string(), messageId: z.string(), x: z.number(), y: z.number() }),
    ),
  }),
  z.object({ type: z.literal('file'), name: z.string(), mediaType: z.string(), size: z.number(), url: z.string() }),
  z.object({
    type: z.literal('document'),
    file: z.string().optional(),
    title: z.string(),
    quote: z.string(),
    start: z.number(),
    end: z.number(),
  }),
  z.object({ type: z.literal('code'), file: z.string(), line: z.number().optional(), column: z.number().optional() }),
]);
export const threadAnchorViewSchema = z.discriminatedUnion('type', [
  elementAnchorSchema.extend({
    target: elementAnchorSchema.shape.target.extend({ text: z.string().min(1).optional() }),
  }),
  anchorSchema.options[1],
  anchorSchema.options[2],
]);
export const threadMessageViewSchema = messageSchema.omit({ anchor: true, sources: true }).extend({
  anchor: threadAnchorViewSchema.optional(),
  attachments: z.array(threadAttachmentSchema).optional(),
});
export const threadViewSchema = z.object({
  id: z.string(),
  status: threadStatusSchema,
  createdAt: z.string(),
  resolvedAt: z.string().optional(),
  anchor: threadAnchorViewSchema,
  messages: z.array(threadMessageViewSchema),
});
export const threadListResponseSchema = z.object({ collectionId: z.string(), threads: z.array(threadViewSchema) });
export const threadDetailResponseSchema = z.object({
  collectionId: z.string(),
  thread: threadViewSchema,
  actions: threadActionsSchema,
});
export const threadMutationResponseSchema = z.object({
  collectionId: z.string(),
  thread: threadViewSchema,
  message: threadMessageViewSchema.optional(),
});
export const replyThreadRequestSchema = messageInputSchema.extend({ author: authorSchema.default('agent') });
export const createThreadRequestSchema = replyThreadRequestSchema.extend({
  anchor: anchorSchema.default({ type: 'collection' }),
});
export const transitionThreadRequestSchema = z.object({
  body: messageInputSchema.shape.body.optional(),
  author: authorSchema.default('agent'),
});

export type ThreadActions = z.infer<typeof threadActionsSchema>;
export type ThreadAttachment = z.infer<typeof threadAttachmentSchema>;
export type ThreadAnchorView = z.infer<typeof threadAnchorViewSchema>;
export type ThreadMessageView = z.infer<typeof threadMessageViewSchema>;
export type ThreadView = z.infer<typeof threadViewSchema>;
export type ThreadListResponse = z.infer<typeof threadListResponseSchema>;
export type ThreadDetailResponse = z.infer<typeof threadDetailResponseSchema>;
export type ThreadMutationResponse = z.infer<typeof threadMutationResponseSchema>;
export type CreateThreadRequest = z.infer<typeof createThreadRequestSchema>;
export type ReplyThreadRequest = z.infer<typeof replyThreadRequestSchema>;
export type TransitionThreadRequest = z.infer<typeof transitionThreadRequestSchema>;
