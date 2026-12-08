import type { PreviewObservations } from './repository';
import type { ThreadMatch } from '../collection-file';
import { DEFAULT_VIEWPORT_OPTIONS, type ViewportOption } from '../viewports';

/** Bounded observations belong to one running preview service. */
export class RuntimeObservations implements PreviewObservations {
  private readonly matches = new Map<string, ThreadMatch>();
  private viewports: ViewportOption[] | undefined;

  reportMatch(collectionId: string, threadId: string, match: ThreadMatch): void {
    const key = this.key(collectionId, threadId);
    this.matches.delete(key);
    this.matches.set(key, structuredClone(match));
    if (this.matches.size > 10000) this.matches.delete(this.matches.keys().next().value!);
  }

  threadMatch(collectionId: string, threadId: string): ThreadMatch | undefined {
    return structuredClone(this.matches.get(this.key(collectionId, threadId)));
  }

  reportViewports(options: ViewportOption[]): void {
    this.viewports = options.length ? structuredClone(options) : undefined;
  }

  viewportOptions(): { options: readonly ViewportOption[]; known: boolean } {
    return { options: structuredClone(this.viewports ?? DEFAULT_VIEWPORT_OPTIONS), known: !!this.viewports };
  }

  private key(collectionId: string, threadId: string): string {
    return `${collectionId}\u0000${threadId}`;
  }
}
