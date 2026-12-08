import { assetSchema, MAX_ASSET_BYTES, type Asset } from './contracts/assets';

/** Binary transport is separate from JSON domain operations. */
export class HttpAssetClient {
  constructor(private readonly baseUrl: string = globalThis.location?.origin ?? 'http://127.0.0.1:6006') {}
  async upload(bytes: Blob, name: string, mediaType: string): Promise<Asset> {
    if (bytes.size > MAX_ASSET_BYTES) throw new Error('Files must be at most 6 MB');
    const response = await fetch(new URL('/storyfeedback/assets', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': mediaType, 'x-storyfeedback-file-name': encodeURIComponent(name) },
      body: bytes,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message ?? 'Attachment upload failed');
    return assetSchema.parse(result);
  }
}
