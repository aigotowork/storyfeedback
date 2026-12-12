import { z } from 'zod';

export const MAX_ASSET_BYTES = 6000000;
export const assetIdSchema = z.string().regex(/^\d{13,}\.[a-z0-9]{1,10}$/);
export const assetSchema = z
  .object({
    id: assetIdSchema,
    name: z.string().min(1).max(255),
    mediaType: z.string().min(1).max(200),
    size: z.number().int().nonnegative().max(MAX_ASSET_BYTES),
    location: z.discriminatedUnion('type', [
      z.object({
        type: z.literal('local'),
        path: z.string().regex(/^assets\/\d{13,}\.[a-z0-9]{1,10}$/),
      }),
      z.object({ type: z.literal('remote'), url: z.url().refine((url) => url.startsWith('https://')) }),
    ]),
  })
  .superRefine((asset, context) => {
    const path = `assets/${asset.id}`;
    if (asset.location.type === 'local' && asset.location.path !== path) {
      context.addIssue({ code: 'custom', path: ['location', 'path'], message: 'Asset path must match its ID' });
    }
  });
export type Asset = z.infer<typeof assetSchema>;

export class AssetReference {
  readonly value: Asset;
  constructor(value: Asset) {
    this.value = assetSchema.parse(value);
  }
  get url(): string {
    return this.value.location.type === 'remote' ? this.value.location.url : `/storyfeedback/assets/${this.value.id}`;
  }

  matches(asset: Asset): boolean {
    return JSON.stringify(this.value) === JSON.stringify(assetSchema.parse(asset));
  }
}
