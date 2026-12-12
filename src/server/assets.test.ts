import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { AssetReference } from '../contracts/assets';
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
    expect(first.id).toMatch(/^\d{13,}\.txt$/);
    expect(second.id).not.toBe(first.id);
    expect(first.location).toEqual({ type: 'local', path: `assets/${first.id}` });
    expect(new AssetReference(first).url).toBe(`/storyfeedback/assets/${first.id}`);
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
        id: '1797053269346.txt',
        location: {
          type: 'local',
          path: 'assets/1797053269346.txt',
        },
      }),
    );
    await expect(repository.get(asset.id)).rejects.toMatchObject({ code: 'INVALID_FILE' });
    await writeFile(metadataPath, JSON.stringify(asset));
    await writeFile(repository.absolutePath(asset)!, 'world');
    expect(await repository.read(asset.id)).toEqual(Buffer.from('world'));
    await writeFile(repository.absolutePath(asset)!, 'hi');
    await expect(repository.get(asset.id)).rejects.toMatchObject({ code: 'INVALID_FILE' });
    await rm(repository.absolutePath(asset)!);
    await expect(repository.get(asset.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('uses media types, safe filename extensions, and unique timestamps across repository instances', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'storyfeedback-asset-extensions-'));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1765514718587);
  try {
    const types = [
      ['image/png', 'png'],
      ['image/jpeg', 'jpg'],
      ['image/webp', 'webp'],
      ['image/gif', 'gif'],
      ['image/svg+xml', 'svg'],
      ['text/plain; charset=utf-8', 'txt'],
      ['application/json', 'json'],
      ['application/pdf', 'pdf'],
      ['application/octet-stream', 'custom'],
    ];
    const assets = await Promise.all(
      types.map(([type, extension]) =>
        new FileAssetRepository(directory).put(Buffer.from(extension!), 'name.CUSTOM', type!),
      ),
    );
    expect(new Set(assets.map((asset) => asset.id)).size).toBe(types.length);
    assets.forEach((asset, index) => expect(asset.id).toMatch(new RegExp(`^\\d{13,}\\.${types[index]![1]}$`)));
    const fallback = await new FileAssetRepository(directory).put(Buffer.from('x'), 'unsafe.💥', 'unknown/type');
    expect(fallback.id).toMatch(/^\d{13,}\.bin$/);
    const nextMs = Number(fallback.id.split('.')[0]) + 1;
    const occupiedId = `${nextMs}.txt`;
    await writeFile(join(directory, 'assets', occupiedId), 'existing bytes');
    clock.mockReturnValue(nextMs);
    const collision = await new FileAssetRepository(directory).put(Buffer.from('new'), 'notes.txt', 'text/plain');
    expect(collision.id).toBe(`${nextMs + 1}.txt`);
    expect(await readFile(join(directory, 'assets', occupiedId), 'utf8')).toBe('existing bytes');
  } finally {
    clock.mockRestore();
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
      id: '1797053269346.txt',
      name: 'missing.txt',
      mediaType: 'text/plain',
      size: 5,
      location: { type: 'local' as const, path: 'assets/1797053269346.txt' },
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
