import type { CollectionFile, ThreadMatch } from '../collection-file';
import type { CollectionListing } from '../contracts/collections';
import type { ViewportOption } from '../viewports';
import type { CommandContext } from '../contracts/context';
import type { AssetRepository } from './assets';

export interface ExecutionContext extends CommandContext {
  fingerprint: string;
}

export interface CollectionChange<R> {
  collection: CollectionFile;
  result: R;
  unchanged?: boolean;
}

/** Storage owns atomic commits; the callback owns the domain change. */
export interface CollectionRepository {
  readonly assets: AssetRepository;
  now(): Date;
  list(): Promise<CollectionListing>;
  read(id: string): Promise<CollectionFile>;
  insert(collection: CollectionFile, context: ExecutionContext): Promise<CollectionFile>;
  remove(id: string, context: ExecutionContext): Promise<{ id: string }>;
  transact<R>(
    id: string,
    change: (collection: CollectionFile) => CollectionChange<R>,
    context: ExecutionContext,
  ): Promise<{
    collection: CollectionFile;
    result: R;
  }>;
}

/** Observations describe a running preview and never become collection state. */
export interface PreviewObservations {
  reportMatch(collectionId: string, threadId: string, match: ThreadMatch): void;
  threadMatch(collectionId: string, threadId: string): ThreadMatch | undefined;
  reportViewports(options: ViewportOption[]): void;
  viewportOptions(): { options: readonly ViewportOption[]; known: boolean };
}
