import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, link, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { assetSchema, assetIdSchema, MAX_ASSET_BYTES, type Asset } from '../contracts/assets';
import type { AssetRepository } from '../application/assets';
import { StoryfeedbackError } from '../contracts/errors';

/** Immutable content-addressed files. Metadata is published only after the bytes exist. */
export class FileAssetRepository implements AssetRepository {
  constructor(private readonly directory: string) {}

  private async publish(path: string, bytes: Uint8Array | string): Promise<void> {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, bytes);
    try {
      await link(temporary, path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async put(bytes: Uint8Array, name: string, mediaType: string): Promise<Asset> {
    if (bytes.byteLength > MAX_ASSET_BYTES) throw new StoryfeedbackError('INVALID_INPUT', 'Files must be at most 6 MB');
    const id = createHash('sha256')
      .update(JSON.stringify([name, mediaType]))
      .update(bytes)
      .digest('hex');
    const asset = assetSchema.parse({
      id,
      name,
      mediaType,
      size: bytes.byteLength,
      location: { type: 'local', path: `assets/${id}.bin` },
    });
    await mkdir(join(this.directory, 'assets'), { recursive: true });
    await this.publish(join(this.directory, 'assets', `${id}.bin`), bytes);
    await this.publish(join(this.directory, 'assets', `${id}.json`), JSON.stringify(asset));
    return this.get(id);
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
      const digest = createHash('sha256')
        .update(JSON.stringify([asset.name, asset.mediaType]))
        .update(bytes)
        .digest('hex');
      if (bytes.length !== asset.size || digest !== id)
        throw new StoryfeedbackError('INVALID_FILE', 'Asset bytes do not match their content identity');
      return bytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new StoryfeedbackError('NOT_FOUND', 'Asset not found');
      throw error;
    }
  }
}
