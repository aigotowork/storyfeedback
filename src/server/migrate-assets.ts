import { readdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FileAssetRepository } from './assets';
import { parseCollectionFile } from '../collection-file';

/** Explicit conversion of embedded attachments, including persisted retry results. */
export class AssetMigration {
  constructor(private readonly directory: string) {}
  async run(): Promise<number> {
    const repository = new FileAssetRepository(this.directory);
    const files = (await readdir(this.directory)).filter((name) => name.endsWith('.json'));
    let changed = 0;
    for (const file of files) {
      const path = join(this.directory, file);
      const original = await readFile(path, 'utf8');
      let converted = false;
      const visit = async (value: unknown): Promise<unknown> => {
        if (Array.isArray(value)) return Promise.all(value.map(visit));
        if (!value || typeof value !== 'object') return value;
        const record = value as Record<string, unknown>;
        if (record.schemaVersion === 4 && record.view === 'canvas') {
          converted = true;
          record.view = 'grid';
        }
        if ((record.type === 'file' || record.type === 'screenshot') && typeof record.dataUrl === 'string') {
          const match = /^data:([^,]*);base64,([A-Za-z0-9+/=]+)$/.exec(record.dataUrl);
          if (!match) throw new Error(`Invalid attachment in ${file}`);
          const mediaType = match[1] || 'application/octet-stream';
          const bytes = Buffer.from(match[2]!, 'base64');
          const asset = await repository.put(bytes, String(record.name ?? 'screenshot.png'), mediaType);
          const { dataUrl: _embedded, ...metadata } = record;
          void _embedded;
          converted = true;
          return { ...metadata, asset };
        }
        return Object.fromEntries(
          await Promise.all(Object.entries(record).map(async ([key, entry]) => [key, await visit(entry)])),
        );
      };
      const collection = await visit(JSON.parse(original));
      if (!converted) continue;
      const validated = parseCollectionFile(JSON.stringify(collection));
      if (!validated.ok) throw new Error(`${file}: ${validated.errors.join('; ')}`);
      if ((await readFile(path, 'utf8')) !== original) throw new Error(`${file} changed during migration`);
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(collection, null, 2)}\n`);
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
      changed++;
    }
    return changed;
  }
}
