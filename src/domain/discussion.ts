import {
  createId,
  messageSchema,
  threadSchema,
  isBareTarget,
  type Anchor,
  type Author,
  type Thread,
  type Message,
  type MessageInput,
  type TargetIdentityFacts,
} from '../collection-file';
import { Reference, TargetEvidence } from './evidence';
import { AssetReference } from '../contracts/assets';
import type { ThreadAnchorView, ThreadAttachment, ThreadView } from '../contracts/threads';

export type { MessageInput } from '../collection-file';

/** A discussion owns its messages and the open/resolved lifecycle. */
export class Discussion {
  private readonly state: Thread;

  private constructor(state: Thread) {
    this.state = threadSchema.parse(state);
  }

  static restore(state: Thread): Discussion {
    return new Discussion(state);
  }

  static start(anchor: Anchor, input: MessageInput, at: Date): Discussion {
    const id = createId('thread');
    return Discussion.restore({
      id,
      anchor,
      status: 'open',
      createdAt: at.toISOString(),
      messages: [Discussion.message(id, input, at, anchor)],
    });
  }

  get first(): Message {
    return structuredClone(this.state.messages[0]!);
  }
  get latest(): Message {
    return structuredClone(this.state.messages.at(-1)!);
  }
  get waitingOn(): Author | undefined {
    return this.state.status === 'open' ? (this.latest.author === 'user' ? 'agent' : 'user') : undefined;
  }

  append(input: MessageInput, at: Date): { discussion: Discussion; message: Message } {
    const message = Discussion.message(this.state.id, input, at, this.state.anchor);
    return { discussion: Discussion.restore({ ...this.state, messages: [...this.state.messages, message] }), message };
  }

  resolve(at: Date): Discussion {
    if (this.state.status === 'resolved') return this;
    return new Discussion({ ...this.state, status: 'resolved', resolvedAt: at.toISOString() });
  }

  reopen(): Discussion {
    if (this.state.status === 'open') return this;
    const state = { ...this.state, status: 'open' as const };
    delete state.resolvedAt;
    return new Discussion(state);
  }

  identifyTarget(facts: TargetIdentityFacts): Discussion {
    const { anchor } = this.state;
    if (anchor.type !== 'element' || !isBareTarget(anchor.target)) return this;
    const target = { ...anchor.target, html: facts.html, text: facts.text };
    const role = target.role ?? facts.role;
    if (role) target.role = role;
    if (facts.name) target.name = facts.name;
    if (facts.context !== undefined) target.context = facts.context;
    if (facts.lookAlikes !== undefined) target.lookAlikes = facts.lookAlikes;
    return new Discussion({ ...this.state, anchor: { ...anchor, target } });
  }

  toJSON(): Thread {
    return structuredClone(this.state);
  }

  toView(): ThreadView {
    const state = this.toJSON();
    return {
      ...state,
      anchor: Discussion.anchorView(state.anchor),
      messages: state.messages.map(({ sources, anchor, ...message }) => {
        const evidence = new TargetEvidence(anchor ?? state.anchor);
        const attachments: ThreadAttachment[] = [];
        for (const source of sources ?? []) {
          if (evidence.covers(source)) continue;
          switch (source.type) {
            case 'screenshot': {
              const { asset, ...attachment } = source;
              attachments.push({ ...attachment, url: new AssetReference(asset).url });
              break;
            }
            case 'file': {
              const { asset, ...attachment } = source;
              attachments.push({ ...attachment, url: new AssetReference(asset).url });
              break;
            }
            case 'document': {
              attachments.push({
                type: 'document',
                ...(source.file ? { file: source.file } : {}),
                title: source.title,
                quote: source.quote,
                start: source.start,
                end: source.end,
              });
              break;
            }
            case 'code':
              attachments.push(source);
          }
        }
        return {
          ...message,
          ...(anchor && JSON.stringify(anchor) !== JSON.stringify(state.anchor)
            ? { anchor: Discussion.anchorView(anchor) }
            : {}),
          ...(attachments.length ? { attachments } : {}),
        };
      }),
    };
  }

  private static anchorView(anchor: Anchor): ThreadAnchorView {
    if (anchor.type !== 'element' || anchor.target.text !== '') return anchor;
    const target = { ...anchor.target } as Omit<typeof anchor.target, 'text'> & { text?: string };
    delete target.text;
    return { ...anchor, target };
  }

  private static message(threadId: string, input: MessageInput, at: Date, anchor: Anchor): Message {
    const id = createId('message');
    const sources = input.sources?.map((source) => new Reference(source).bind(threadId, id));
    return messageSchema.parse({
      id,
      author: input.author,
      body: input.body,
      createdAt: at.toISOString(),
      ...(input.anchor && JSON.stringify(input.anchor) !== JSON.stringify(anchor) ? { anchor: input.anchor } : {}),
      ...(sources ? { sources } : {}),
    });
  }
}
