import type { Attachment } from 'opencode-composer-bridge';
import type { CommentSource, ElementTarget, Message, Thread } from '../../collection-file';
import { AssetReference } from '../../contracts/assets';

export class ComposerContext {
  private readonly messages: readonly Message[];
  private readonly sources: CommentSource[];
  private readonly target: ElementTarget | undefined;

  constructor(
    private readonly thread: Thread,
    private readonly about: string,
    private readonly url: string,
    private readonly message?: Message,
    private readonly material?: CommentSource,
    private readonly collectionId?: string,
  ) {
    this.messages = message ? [message] : thread.messages;
    this.sources = material ? [material] : this.messages.flatMap((entry) => entry.sources ?? []);
    const anchor = message?.anchor ?? thread.anchor;
    this.target = anchor.type === 'element' ? anchor.target : undefined;
  }

  toAttachment(): Attachment {
    const heading = `Storyfeedback · ${this.material ? 'Attachment' : this.message ? 'Message' : 'Thread'} · ${this.thread.status}`;
    const feedback = `Feedback: ${this.messages.map((entry) => `${entry.author}: ${entry.body}`).join('\n')}`;
    const reference = `Thread: ${this.thread.id}${this.message ? ` · Message: ${this.message.id}` : ''}`;
    return {
      comment: this.formatWithinLimit(heading, feedback, this.targetLines(), reference, this.locationLines()),
      source: {
        url: this.url,
        label: this.about.slice(0, 100),
        selector: this.target?.selector.slice(0, 500),
      },
      images: this.primaryImage(),
    };
  }

  private resolveCollectionId(): string | undefined {
    const pageUrl = new URL(this.url);
    const storyId = pageUrl.searchParams.get('id') ?? pageUrl.searchParams.get('path')?.replace(/^\/story\//, '');
    return this.collectionId ?? storyId?.match(/^storyfeedback-collection-(.+)--collection$/)?.[1];
  }

  private canonicalFile(file: string): string {
    return file.replace(/^(?:\.\/|\/)+/, '');
  }

  private location(file: string | undefined, line?: number, column?: number): string | undefined {
    if (!file) return undefined;
    return `${this.canonicalFile(file)}${line ? `:${line}${column ? `:${column}` : ''}` : ''}`;
  }

  private sourceLocation(source: CommentSource): string | undefined {
    if (source.type === 'code') return this.location(source.file, source.line, source.column);
    if (source.type === 'react') return source.file ? this.canonicalFile(source.file) : undefined;
    if (source.type === 'html') return this.canonicalFile(source.target.importPath);
    return undefined;
  }

  private sourceFile(location: string): string {
    return location.replace(/:\d+(?::\d+)?$/, '');
  }

  private targetLines(): string[] {
    const target = this.target;
    if (!target) return this.about ? [`Target: ${this.about}`] : [];
    const lines = [`Target: ${this.about || target.title}`];
    const state = target.snapshot?.state ?? {};
    if (Object.keys(state).length) {
      lines.push(
        `State: ${Object.entries(state)
          .map(([key, value]) => `${key}=${String(value)}`)
          .join(', ')}`,
      );
    }
    const component = target.component;
    const reactLocation = this.location(
      component?.source?.fileName,
      component?.source?.lineNumber,
      component?.source?.columnNumber,
    );
    if (component && (reactLocation || component.name)) {
      lines.push(`Component: ${component.name}${reactLocation ? ` · ${reactLocation}` : ''}`);
    }
    if (component?.tree?.length) lines.push(`Component Tree: ${component.tree.join(' > ')}`);
    const codeLocations = [
      ...new Set(
        [
          this.location(target.importPath),
          this.location(
            target.snapshot?.usage?.fileName,
            target.snapshot?.usage?.lineNumber,
            target.snapshot?.usage?.columnNumber,
          ),
          this.location(component?.usage?.fileName, component?.usage?.lineNumber, component?.usage?.columnNumber),
          ...this.sources.map((source) => this.sourceLocation(source)),
        ].filter((entry): entry is string => !!entry),
      ),
    ];
    const sourceFiles = codeLocations.filter((entry) => {
      if (entry === reactLocation) return false;
      const file = this.sourceFile(entry);
      if (entry !== file) return true;
      return (
        file !== this.sourceFile(reactLocation ?? '') &&
        file !== this.canonicalFile(target.importPath) &&
        !codeLocations.some((other) => other !== entry && this.sourceFile(other) === file)
      );
    });
    if (sourceFiles.length) lines.push(`Source: ${sourceFiles.join(', ')}`);
    if (target.snapshot?.viewport.width && target.snapshot.viewport.height) {
      lines.push(`Viewport: ${target.snapshot.viewport.width}×${target.snapshot.viewport.height}`);
    }
    return lines;
  }

  private locationLines(): string[] {
    const collectionId = this.resolveCollectionId();
    const lines = [
      ...(collectionId
        ? [
            `Detailed: curl -fsS "${new URL(`/storyfeedback/collections/${encodeURIComponent(collectionId)}/threads/${encodeURIComponent(this.thread.id)}`, this.url).href}"`,
          ]
        : []),
      ...(this.target?.snapshot?.url ? [`Story: ${this.target.snapshot.url}`] : []),
      ...this.sources.flatMap((source) => {
        if (source.type === 'file' || source.type === 'screenshot') {
          const label = source.type === 'screenshot' ? 'Screenshot' : 'Attachment';
          return [`${label}: ${new URL(new AssetReference(source.asset).url, this.url).href}`];
        }
        if (source.type === 'document')
          return [`Reference: ${source.file ? `${source.file}: ${source.quote}` : source.quote}`];
        return [];
      }),
    ];
    if (
      !this.target?.snapshot?.url &&
      !this.sources.some((source) => source.type === 'file' || source.type === 'screenshot')
    ) {
      lines.push(`Story: ${this.url}`);
    }
    return [...new Set(lines)];
  }

  private formatWithinLimit(
    heading: string,
    feedback: string,
    target: string[],
    reference: string,
    locations: string[],
  ): string {
    const comment = [heading, feedback, ...target, reference, ...locations].join('\n');
    if (comment.length <= 2000) return comment;

    const marker = '[More at source]';
    const fixed = [heading, ...target, reference, ...locations];
    const feedbackBudget = 2000 - [...fixed, marker, '…'].join('\n').length - 1;
    if (feedbackBudget >= 'Feedback: '.length) {
      return [heading, `${feedback.slice(0, feedbackBudget)}…`, ...target, reference, marker, ...locations].join('\n');
    }

    // Bound oversized target facts or reference quotes as well as discussion text.
    const lines = [heading, 'Feedback: …', ...target, reference, marker, ...locations];
    let remaining = 2000 - lines.length + 1;
    return lines
      .map((line, index) => {
        const budget = Math.max(0, Math.floor(remaining / (lines.length - index)));
        const bounded = line.length > budget ? `${line.slice(0, Math.max(0, budget - 1))}${budget ? '…' : ''}` : line;
        remaining -= bounded.length;
        return bounded;
      })
      .join('\n')
      .slice(0, 2000);
  }

  private primaryImage(): string[] {
    const source = this.sources.find(
      (entry) =>
        (entry.type === 'screenshot' || entry.type === 'file') &&
        entry.asset.mediaType === 'image/png' &&
        entry.asset.size <= 524288,
    );
    return source && (source.type === 'file' || source.type === 'screenshot')
      ? [new URL(new AssetReference(source.asset).url, this.url).href]
      : [];
  }
}

export function composerAttachment(
  thread: Thread,
  about: string,
  url: string,
  message?: Message,
  material?: CommentSource,
  collectionId?: string,
): Attachment {
  return new ComposerContext(thread, about, url, message, material, collectionId).toAttachment();
}
