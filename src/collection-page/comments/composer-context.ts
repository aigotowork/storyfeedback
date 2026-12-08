import type { Attachment } from 'opencode-composer-bridge';
import type { CommentSource, Message, Thread } from '../../collection-file';
import { AssetReference } from '../../contracts/assets';

export function composerAttachment(
  thread: Thread,
  about: string,
  url: string,
  message?: Message,
  material?: CommentSource,
): Attachment {
  const messages = message ? [message] : thread.messages;
  const sources = material ? [material] : messages.flatMap((entry) => entry.sources ?? []);
  const links = sources.map((source) => {
    if (source.type === 'file' || source.type === 'screenshot') {
      return new URL(new AssetReference(source.asset).url, url).href;
    }
    if (source.type === 'document') return `${source.file ?? source.title}\n${source.quote}`;
    if (source.type === 'html') return source.target.selector;
    return source.type === 'react' ? (source.file ?? source.name) : source.file;
  });
  const anchor = message?.anchor ?? thread.anchor;
  const target = anchor.type === 'element' ? anchor.target : undefined;
  const heading = `Storyfeedback · ${material ? 'Attachment' : message ? 'Message' : 'Thread'} · ${thread.status}`;
  const guide = new URL('/storyfeedback/usage', url).href;
  const reference = `${url}\nThread: ${thread.id}${message ? ` · Message: ${message.id}` : ''}\nHTTP guide: curl -fsS ${guide}`;
  const content = [about, target?.selector, ...links, ...messages.map((entry) => `${entry.author}: ${entry.body}`)]
    .filter(Boolean)
    .join('\n\n');
  const budget = 2000 - heading.length - reference.length - 4;
  const body = content.length > budget ? `${content.slice(0, Math.max(0, budget - 20))}\n[More at source]` : content;
  const image = sources.find(
    (source) =>
      (source.type === 'screenshot' || source.type === 'file') &&
      source.asset.mediaType === 'image/png' &&
      source.asset.size <= 524288,
  );
  return {
    comment: `${heading}\n${reference}\n\n${body}`,
    source: {
      url,
      label: about.slice(0, 100),
      selector: target?.selector.slice(0, 500),
    },
    images:
      image && (image.type === 'file' || image.type === 'screenshot')
        ? [new URL(new AssetReference(image.asset).url, url).href]
        : [],
  };
}
