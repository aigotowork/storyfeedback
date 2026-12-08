import { z } from 'zod';
import { collectionFileSchema, collectionViewSchema } from '../collection-file';

export const collectionSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  view: collectionViewSchema,
  itemCount: z.number().int().nonnegative(),
  threadCount: z.number().int().nonnegative(),
  openThreadCount: z.number().int().nonnegative(),
});

export const invalidCollectionSchema = z.object({
  id: z.string(),
  file: z.string(),
  errors: z.array(z.string()),
});

export const collectionListingSchema = z.object({
  collections: z.array(collectionSummarySchema),
  invalid: z.array(invalidCollectionSchema),
});

export const collectionChangeSourceSchema = z.enum(['store', 'external']);
export const collectionChangeEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('changed'),
    id: z.string(),
    collection: collectionFileSchema,
    source: collectionChangeSourceSchema,
  }),
  z.object({ type: z.literal('deleted'), id: z.string(), source: collectionChangeSourceSchema }),
  z.object({ type: z.literal('invalid'), id: z.string(), errors: z.array(z.string()), source: z.literal('external') }),
]);

export type CollectionSummary = z.infer<typeof collectionSummarySchema>;
export type InvalidCollection = z.infer<typeof invalidCollectionSchema>;
export type CollectionListing = z.infer<typeof collectionListingSchema>;
export type CollectionChangeSource = z.infer<typeof collectionChangeSourceSchema>;
export type CollectionChangeEvent = z.infer<typeof collectionChangeEventSchema>;
