import type { Asset } from '../contracts/assets';

export interface AssetRepository {
  put(bytes: Uint8Array, name: string, mediaType: string): Promise<Asset>;
  get(id: string): Promise<Asset>;
  read(id: string): Promise<Uint8Array>;
  absolutePath(asset: Asset): string | undefined;
}
