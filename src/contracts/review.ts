import { z } from 'zod';
import {
  anchorSchema,
  authorSchema,
  commentSourceSchema,
  collectionViewSchema,
  threadMatchSchema,
  threadStatusSchema,
  positionSchema,
} from '../collection-file';

/** Review projections enrich domain records with Storybook discovery and live target observations. */
export const storySummarySchema = z.object({
  itemId: z.string(),
  storyId: z.string(),
  title: z.string().optional(),
  storyName: z.string().optional(),
  storyFile: z.string().optional(),
  missing: z.literal(true).optional(),
  note: z.string().optional(),
  viewport: z.union([z.string(), z.number()]).optional(),
  position: positionSchema.optional(),
  height: z.number().optional(),
});
export const pinMatchSchema = z.union([threadMatchSchema, z.object({ state: z.literal('unchecked') })]);
export const threadLocationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('collection') }),
  z.object({
    type: z.literal('story'),
    itemId: z.string(),
    inCollection: z.boolean(),
    storyId: z.string(),
    title: z.string().optional(),
    storyFile: z.string().optional(),
    offset: z.object({ x: z.number(), y: z.number() }).optional(),
  }),
  z.object({
    type: z.literal('element'),
    itemId: z.string(),
    inCollection: z.boolean(),
    storyId: z.string(),
    title: z.string(),
    storyFile: z.string(),
    selector: z.string(),
    role: z.string().optional(),
    name: z.string().optional(),
    context: z.string().optional(),
    text: z.string(),
    html: z.string(),
    match: pinMatchSchema,
  }),
]);
export const threadSummarySchema = z.object({
  number: z.number().int().positive(),
  collectionId: z.string(),
  threadId: z.string(),
  status: threadStatusSchema,
  createdAt: z.string(),
  resolvedAt: z.string().optional(),
  lastAuthor: authorSchema,
  lastMessageAt: z.string(),
  waitingOn: authorSchema.optional(),
  location: threadLocationSchema,
  messages: z.array(
    z.object({
      id: z.string(),
      author: authorSchema,
      body: z.string(),
      createdAt: z.string(),
      label: z.string(),
      sources: z.array(commentSourceSchema),
      anchor: anchorSchema.optional(),
    }),
  ),
});
export const collectionOverviewSchema = z.object({
  collectionId: z.string(),
  name: z.string(),
  description: z.string().optional(),
  arrangement: collectionViewSchema,
  viewport: z.union([z.string(), z.number()]).optional(),
  url: z.string(),
  updatedAt: z.string(),
  stories: z.array(storySummarySchema),
  threadCount: z.number().int().nonnegative(),
  openThreadCount: z.number().int().nonnegative(),
});
export const collectionDetailsSchema = collectionOverviewSchema.extend({
  createdAt: z.string(),
  threads: z.array(threadSummarySchema),
});
export type StorySummary = z.infer<typeof storySummarySchema>;
export type PinMatch = z.infer<typeof pinMatchSchema>;
export type ThreadLocation = z.infer<typeof threadLocationSchema>;
export type ThreadSummary = z.infer<typeof threadSummarySchema>;
export type CollectionOverview = z.infer<typeof collectionOverviewSchema>;
export type CollectionDetails = z.infer<typeof collectionDetailsSchema>;
