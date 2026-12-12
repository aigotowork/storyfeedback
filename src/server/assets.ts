import { mkdir, readFile, writeFile, link, rm, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { assetSchema, assetIdSchema, MAX_ASSET_BYTES, type Asset } from '../contracts/assets';
import type { AssetRepository } from '../application/assets';
import { StoryfeedbackError } from '../contracts/errors';

const mediaExtensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'text/plain': 'txt',
  'application/json': 'json',
  'application/pdf': 'pdf',
};
let lastMs = 0;

/** Immutable files. Metadata is published only after the bytes exist. */
export class FileAssetRepository implements AssetRepository {
  constructor(private readonly directory: string) {}

  private async publish(path: string, bytes: Uint8Array | string): Promise<boolean> {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    try {
      await link(temporary, path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async put(bytes: Uint8Array, name: string, mediaType: string): Promise<Asset> {
    if (bytes.byteLength > MAX_ASSET_BYTES) throw new StoryfeedbackError('INVALID_INPUT', 'Files must be at most 6 MB');
    const nameExtension = extname(name).slice(1).toLowerCase();
    const extension =
      mediaExtensions[mediaType.split(';')[0]!.trim().toLowerCase()] ??
      (/^[a-z0-9]{1,10}$/.test(nameExtension) ? nameExtension : 'bin');
    await mkdir(join(this.directory, 'assets'), { recursive: true });
    while (true) {
      lastMs = Math.max(Date.now(), lastMs + 1);
      const id = `${lastMs}.${extension}`;
      const asset = assetSchema.parse({
        id,
        name,
        mediaType,
        size: bytes.byteLength,
        location: { type: 'local', path: `assets/${id}` },
      });
      if (!(await this.publish(join(this.directory, 'assets', id), bytes))) continue;
      if (!(await this.publish(join(this.directory, 'assets', `${id}.json`), JSON.stringify(asset)))) continue;
      return this.get(id);
    }
  }

  async get(id: string): Promise<Asset> {
    if (!assetIdSchema.safeParse(id).success) throw new StoryfeedbackError('NOT_FOUND', 'Asset not found');
    try {
      const parsed = assetSchema.safeParse(
        JSON.parse(await readFile(join(this.directory, 'assets', `${id}.json`), 'utf8')),
      );
      if (!parsed.success || parsed.data.id !== id || parsed.data.location.type !== 'local')
        throw new StoryfeedbackError('INVALID_FILE', 'Invalid local asset metadata');
      const file = await stat(this.absolutePath(parsed.data)!);
      if (!file.isFile() || file.size !== parsed.data.size)
        throw new StoryfeedbackError('INVALID_FILE', 'Asset bytes do not match their metadata');
      return parsed.data;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new StoryfeedbackError('NOT_FOUND', 'Asset not found');
      if (error instanceof SyntaxError) throw new StoryfeedbackError('INVALID_FILE', 'Invalid asset metadata JSON');
      throw error;
    }
  }

  absolutePath(asset: Asset): string | undefined {
    asset = assetSchema.parse(asset);
    return asset.location.type === 'local' ? resolve(this.directory, asset.location.path) : undefined;
  }

  async read(id: string): Promise<Uint8Array> {
    const asset = await this.get(id);
    const path = this.absolutePath(asset);
    if (!path) throw new StoryfeedbackError('INVALID_INPUT', 'Remote assets are read through their URL');
    try {
      const bytes = await readFile(path);
      if (bytes.length !== asset.size)
        throw new StoryfeedbackError('INVALID_FILE', 'Asset bytes do not match their metadata');
      return bytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new StoryfeedbackError('NOT_FOUND', 'Asset not found');
      throw error;
    }
  }
}
