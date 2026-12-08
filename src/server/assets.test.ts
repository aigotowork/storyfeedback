import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { FileAssetRepository } from './assets';
import { AssetMigration } from './migrate-assets';
import { createCollectionFile } from '../collection-file';
import { createCollectionStore } from './collection-store';
import { StoryfeedbackService } from '../application/service';

it('persists immutable binary assets and resolves paths across repository restarts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'storyfeedback-assets-'));
  try {
    const repository = new FileAssetRepository(directory);
    const bytes = Buffer.from('Design notes');
    const [first, second] = await Promise.all([
      repository.put(bytes, 'design.txt', 'text/plain'),
      repository.put(bytes, 'design.txt', 'text/plain'),
    ]);
    expect(second).toEqual(first);
    expect(await new FileAssetRepository(directory).get(first.id)).toEqual(first);
    expect(await repository.read(first.id)).toEqual(bytes);
    expect(await readFile(repository.absolutePath(first)!)).toEqual(bytes);
    await expect(repository.get('../outside')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(repository.put(new Uint8Array(6000001), 'large', 'text/plain')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('explicitly migrates embedded assets without changing message identities or retry evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'storyfeedback-asset-migration-'));
  try {
    const collection = createCollectionFile({ id: 'review', name: 'Review' });
    const source = {
      type: 'file',
      name: 'design.txt',
      mediaType: 'text/plain',
      size: 5,
      dataUrl: 'data:text/plain;base64,aGVsbG8=',
    };
    const value = {
      ...collection,
      threads: [
        {
          id: 'thread-one',
          status: 'open',
          anchor: { type: 'collection' },
          createdAt: collection.createdAt,
          messages: [
            { id: 'message-one', author: 'user', body: 'Design', createdAt: collection.createdAt, sources: [source] },
          ],
        },
      ],
    };
    await writeFile(join(directory, 'review.json'), JSON.stringify(value));
    expect(await new AssetMigration(directory).run()).toBe(1);
    expect(await new AssetMigration(directory).run()).toBe(0);
    const text = await readFile(join(directory, 'review.json'), 'utf8');
    expect(text).not.toContain('dataUrl');
    expect(JSON.parse(text).threads[0].messages[0].id).toBe('message-one');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('rejects mismatched metadata and missing or truncated binary resources', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'storyfeedback-asset-corruption-'));
  try {
    const repository = new FileAssetRepository(directory);
    const asset = await repository.put(Buffer.from('hello'), 'notes.txt', 'text/plain');
    const metadataPath = join(directory, 'assets', `${asset.id}.json`);
    await writeFile(
      metadataPath,
      JSON.stringify({
        ...asset,
        id: 'a'.repeat(64),
        location: {
          type: 'local',
          path: `assets/${'a'.repeat(64)}.bin`,
        },
      }),
    );
    await expect(repository.get(asset.id)).rejects.toMatchObject({ code: 'INVALID_FILE' });
    await writeFile(metadataPath, JSON.stringify(asset));
    await writeFile(repository.absolutePath(asset)!, 'world');
    await expect(repository.read(asset.id)).rejects.toMatchObject({ code: 'INVALID_FILE' });
    await writeFile(repository.absolutePath(asset)!, 'hi');
    await expect(repository.get(asset.id)).rejects.toMatchObject({ code: 'INVALID_FILE' });
    await rm(repository.absolutePath(asset)!);
    await expect(repository.get(asset.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('rejects missing local assets before committing discussion state', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'storyfeedback-asset-integrity-'));
  const store = createCollectionStore({ dir: directory });
  try {
    const service = new StoryfeedbackService(store, store);
    await service.execute('create', { id: 'review', name: 'Review' });
    const asset = {
      id: 'a'.repeat(64),
      name: 'missing.txt',
      mediaType: 'text/plain',
      size: 5,
      location: { type: 'local' as const, path: `assets/${'a'.repeat(64)}.bin` },
    };
    await expect(
      service.execute('addThread', {
        collectionId: 'review',
        thread: {
          author: 'user',
          body: 'Missing',
          anchor: { type: 'collection' },
          sources: [{ type: 'file', name: asset.name, mediaType: asset.mediaType, size: asset.size, asset }],
        },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await service.execute('get', { id: 'review' })).threads).toHaveLength(0);
  } finally {
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it('migrates historical arrangements without changing identities or retry evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'storyfeedback-arrangement-migration-'));
  try {
    const collection = {
      ...createCollectionFile({ id: 'review', name: 'Review' }),
      view: 'canvas',
      receipts: { 'request:old': { fingerprint: 'old-fingerprint', result: { view: 'canvas' } } },
    };
    await writeFile(join(directory, 'review.json'), JSON.stringify(collection));
    expect(await new AssetMigration(directory).run()).toBe(1);
    const migrated = JSON.parse(await readFile(join(directory, 'review.json'), 'utf8'));
    expect(migrated).toEqual({ ...collection, view: 'grid' });
    expect(await new AssetMigration(directory).run()).toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
