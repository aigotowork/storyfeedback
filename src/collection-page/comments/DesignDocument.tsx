import React, { useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import { Button } from 'storybook/internal/components';
import { CloseIcon, CommentAddIcon } from '@storybook/icons';
import { styled } from 'storybook/theming/emotion';
import type { CommentSource } from '../../collection-file';

export interface DesignDocumentValue {
  file?: string;
  title: string;
  markdown: string;
}
const Card = styled.aside(({ theme }) => ({
  position: 'absolute',
  left: 'calc(100% + 20px)',
  top: 0,
  width: 460,
  maxHeight: 720,
  display: 'flex',
  flexDirection: 'column',
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: 8,
  boxShadow: '0 8px 28px #0002',
  background: theme.background.content,
  color: theme.color.defaultText,
  fontFamily: theme.typography.fonts.base,
  fontSize: 13,
  lineHeight: 1.65,
  zIndex: 5,
  '& header': {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '8px 12px',
    borderBottom: `1px solid ${theme.appBorderColor}`,
  },
  '& header strong': { flex: 1 },
  '& article': { padding: '8px 20px 20px', overflow: 'auto' },
  '& pre': { padding: 12, overflow: 'auto', borderRadius: 4, background: theme.background.app },
  '& img': { maxWidth: '100%' },
  '& blockquote': { marginLeft: 0, paddingLeft: 12, borderLeft: `3px solid ${theme.color.secondary}` },
}));

export function DesignDocument({
  value,
  commenting,
  onQuote,
  onClose,
}: {
  value: DesignDocumentValue;
  commenting: boolean;
  onQuote: (source: CommentSource) => void;
  onClose: () => void;
}) {
  const content = useRef<HTMLElement>(null);
  return (
    <Card aria-label="Story design document" onPointerDown={(event) => event.stopPropagation()}>
      <header>
        <strong>{value.title}</strong>
        <Button
          variant="ghost"
          size="small"
          padding="small"
          ariaLabel="Quote selected design text"
          onMouseDown={(event) => event.preventDefault()}
          tooltip={commenting ? 'Select text, then attach the quotation to a comment' : 'Open Comments to quote text'}
          disabled={!commenting}
          onClick={() => {
            const selection = content.current?.ownerDocument.getSelection();
            if (
              !selection?.rangeCount ||
              !content.current?.contains(selection.anchorNode) ||
              !content.current.contains(selection.focusNode)
            )
              return;
            const quote = selection.toString().trim();
            if (!quote) return;
            const range = selection.getRangeAt(0);
            const prefix = range.cloneRange();
            prefix.selectNodeContents(content.current);
            prefix.setEnd(range.startContainer, range.startOffset);
            const start = prefix.toString().length;
            onQuote({
              type: 'document',
              ...(value.file ? { file: value.file } : {}),
              title: value.title,
              markdown: value.markdown,
              quote,
              start,
              end: start + range.toString().length,
            });
          }}
        >
          <CommentAddIcon />
        </Button>
        <Button variant="ghost" size="small" padding="small" ariaLabel="Close design document" onClick={onClose}>
          <CloseIcon />
        </Button>
      </header>
      <article ref={content}>
        <ReactMarkdown skipHtml>{value.markdown}</ReactMarkdown>
      </article>
    </Card>
  );
}
