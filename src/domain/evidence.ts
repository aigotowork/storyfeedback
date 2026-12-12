import { commentSourceSchema, type Anchor, type CommentSource, type Thread } from '../collection-file';

/** A screenshot annotation binds a visual position to stable discussion/message identities. */
export class Annotation {
  constructor(readonly value: Extract<CommentSource, { type: 'screenshot' }>['markers'][number]) {}

  bind(threadId: string, messageId: string): Annotation {
    return this.value.messageId === 'draft' ? new Annotation({ ...this.value, threadId, messageId }) : this;
  }
}

/** A message reference owns validation and the binding of annotations when a message is created. */
export class Reference {
  readonly value: CommentSource;

  constructor(value: CommentSource) {
    this.value = commentSourceSchema.parse(value);
  }

  bind(threadId: string, messageId: string): CommentSource {
    if (this.value.type !== 'screenshot') return structuredClone(this.value);
    return {
      ...this.value,
      markers: this.value.markers.map((marker) => new Annotation(marker).bind(threadId, messageId).value),
    };
  }
}

/** Evidence describes only the selected DOM and its nearest local React owner. */
export class TargetEvidence {
  constructor(private readonly anchor: Anchor) {}

  covers(source: CommentSource): boolean {
    const canonicalPath = (path: string) => path.replace(/^(?:\.\/|\/)+/, '');
    return this.sources().some((entry) => {
      if (source.type === 'html' && entry.type === 'html')
        return JSON.stringify(source.target) === JSON.stringify(entry.target);
      if (source.type === 'react' && entry.type === 'react')
        return (
          source.name === entry.name &&
          (!source.file || (entry.file !== undefined && canonicalPath(source.file) === canonicalPath(entry.file)))
        );
      if (source.type === 'code' && entry.type === 'code')
        return (
          canonicalPath(source.file) === canonicalPath(entry.file) &&
          (source.line === undefined || source.line === entry.line) &&
          (source.column === undefined || source.column === entry.column)
        );
      return false;
    });
  }

  sources(): CommentSource[] {
    if (this.anchor.type !== 'element') return [];
    const target = structuredClone(this.anchor.target);
    const sources: CommentSource[] = [
      { type: 'html', target },
      { type: 'code', file: target.importPath },
    ];
    const usage = target.snapshot?.usage;
    if (usage) sources.push({ type: 'code', file: usage.fileName, line: usage.lineNumber, column: usage.columnNumber });
    const component = target.component;
    if (component) {
      sources.push({ type: 'react', name: component.name, file: component.source?.fileName });
      for (const location of [component.source, component.usage]) {
        if (location)
          sources.push({
            type: 'code',
            file: location.fileName,
            line: location.lineNumber,
            column: location.columnNumber,
          });
      }
    }
    return sources.filter(
      (source, index) => sources.findIndex((entry) => JSON.stringify(entry) === JSON.stringify(source)) === index,
    );
  }
}

/** Numbering is a view of stable IDs, never persisted identity. */
export class DiscussionNumbering {
  constructor(private readonly threads: readonly Thread[]) {}
  number(thread: Thread): number {
    const itemId = thread.anchor.type === 'collection' ? null : thread.anchor.itemId;
    return (
      this.threads
        .filter((entry) => (entry.anchor.type === 'collection' ? null : entry.anchor.itemId) === itemId)
        .findIndex((entry) => entry.id === thread.id) + 1
    );
  }
}
