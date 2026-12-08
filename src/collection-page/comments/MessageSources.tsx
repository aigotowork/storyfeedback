import React from 'react';
import { styled } from 'storybook/theming/emotion';
import { CameraIcon, DocumentIcon, ComponentIcon, MarkupIcon } from '@storybook/icons';
import type { CommentSource } from '../../collection-file';
import { AssetReference } from '../../contracts/assets';
import type { Attachment } from 'opencode-composer-bridge';
import { ComposerButton } from './ComposerBridge';

const Sources = styled.div(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 11,
  color: theme.textMutedColor,
  '& summary': { cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 },
  '& svg': { width: 12, height: 12 },
  '& img': {
    display: 'block',
    maxWidth: '100%',
    maxHeight: 220,
    objectFit: 'contain',
    borderRadius: 4,
    border: `1px solid ${theme.appBorderColor}`,
    marginTop: 6,
  },
  '& pre': { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 160, overflow: 'auto' },
  '& blockquote': {
    margin: '6px 0',
    paddingLeft: 8,
    borderLeft: `2px solid ${theme.color.secondary}`,
    whiteSpace: 'pre-wrap',
  },
}));
export function MessageSources({
  sources = [],
  composerInput,
}: {
  sources?: CommentSource[];
  composerInput?: (source: CommentSource) => Attachment;
}) {
  return (
    <Sources>
      {sources.map((source, index) => (
        <details key={index}>
          <summary>
            {source.type === 'screenshot' ? (
              <CameraIcon />
            ) : source.type === 'document' ? (
              <DocumentIcon />
            ) : source.type === 'react' ? (
              <ComponentIcon />
            ) : (
              <MarkupIcon />
            )}
            {source.type === 'screenshot'
              ? 'Screenshot'
              : source.type === 'file'
                ? source.name
                : source.type === 'document'
                  ? source.title
                  : source.type === 'react'
                    ? source.name
                    : source.type === 'code'
                      ? source.file
                      : 'HTML element'}
            {composerInput && <ComposerButton kind="attachment" input={() => composerInput(source)} />}
          </summary>
          {source.type === 'screenshot' ? (
            <a href={new AssetReference(source.asset).url} target="_blank" rel="noreferrer">
              <img
                src={new AssetReference(source.asset).url}
                alt={`Story screenshot with ${source.markers.length} numbered comment locations`}
              />
            </a>
          ) : source.type === 'file' ? (
            <a href={new AssetReference(source.asset).url} download={source.name}>
              {/^image\/(png|jpeg|gif|webp|avif)$/.test(source.mediaType) ? (
                <img src={new AssetReference(source.asset).url} alt={source.name} />
              ) : (
                `Download ${source.name}`
              )}
            </a>
          ) : source.type === 'document' ? (
            <blockquote>{source.quote}</blockquote>
          ) : (
            <pre>{source.type === 'html' ? source.target.html : JSON.stringify(source, null, 2)}</pre>
          )}
        </details>
      ))}
    </Sources>
  );
}
