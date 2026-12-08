/**
 * Pieces shared by the new-thread composer on a pin (`FrameComments`) and the thread sidebar
 * (`ThreadSidebar`): who wrote a message, and a text box with its send button.
 */
import React, { useId, useRef, useState } from 'react';

import { Button, Form } from 'storybook/internal/components';
import { SparkleIcon, UserIcon, PaperClipIcon, CloseIcon } from '@storybook/icons';
import { styled } from 'storybook/theming/emotion';

import { type Author, type CommentSource, MAX_MESSAGE_LENGTH } from '../../collection-file';
import { HttpAssetClient } from '../../assets-client';
import { AssetReference } from '../../contracts/assets';

export function authorLabel(author: Author): string {
  return author === 'agent' ? 'Agent' : 'You';
}

export function AuthorIcon({ author }: { author: Author }) {
  return author === 'agent' ? <SparkleIcon aria-hidden /> : <UserIcon aria-hidden />;
}

/** The agent's colour, readable as text on the theme's content background. */
export const agentText = (theme: { base?: string; color: { purple: string } }) =>
  theme.base === 'dark' ? '#c9a2f2' : theme.color.purple;

export const AuthorName = styled.span(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  fontWeight: theme.typography.weight.bold,
  '&[data-author="agent"]': { color: agentText(theme) },
  '& svg': { width: 12, height: 12 },
}));

export const Muted = styled.span(({ theme }) => ({
  minWidth: 0,
  fontSize: theme.typography.size.s1,
  color: theme.textMutedColor,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
}));

/** The new-thread composer's box inside its popover: what it is about, then the text box. */
export const ComposerCard = styled.div(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  width: 300,
  maxHeight: 420,
  padding: 12,
  boxSizing: 'border-box',
  overflowY: 'auto',
  fontFamily: theme.typography.fonts.base,
  fontSize: theme.typography.size.s2,
  lineHeight: '18px',
  color: theme.color.defaultText,
  background: theme.background.bar,
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: 10,
  boxShadow: '0 6px 24px rgba(0, 0, 0, 0.14)',
  '& textarea': { width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' },
}));

const Actions = styled.div({ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6 });
const Input = styled.div(({ theme }) => ({
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: 8,
  background: theme.background.bar,
  transition: 'border-color 120ms, box-shadow 120ms',
  '&:focus-within': { borderColor: theme.color.secondary, boxShadow: `0 0 0 2px ${theme.color.secondary}20` },
  '& textarea': {
    border: '0 !important',
    boxShadow: 'none !important',
    background: 'transparent',
    padding: '12px !important',
    fontSize: 13,
    lineHeight: '20px',
    resize: 'none',
  },
}));
const Attachments = styled.div(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  padding: '0 10px 10px',
  '& > div': {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    padding: 4,
    border: `1px solid ${theme.appBorderColor}`,
    borderRadius: 6,
  },
  '& img': { width: 56, height: 56, borderRadius: 4, objectFit: 'cover' },
  '& span': { maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11 },
  '& button svg': { width: 12, height: 12 },
}));

const Count = styled.span(({ theme }) => ({
  marginRight: 'auto',
  minWidth: 0,
  fontSize: theme.typography.size.s1,
  color: theme.textMutedColor,
  fontVariantNumeric: 'tabular-nums',
  '&[data-over]': { color: theme.base === 'dark' ? '#ff8a80' : theme.color.negativeText },
}));

/** From this many characters on, the text box shows how many are left. */
const COUNT_FROM = Math.round(MAX_MESSAGE_LENGTH * 0.9);
const formatCount = (count: number) => count.toLocaleString('en-US');

/** What the counter under a text box says, or null while the text is well under the limit. */
export function lengthHint(text: string): { over: boolean; message: string } | null {
  const length = text.trim().length;
  if (length < COUNT_FROM) return null;
  if (length > MAX_MESSAGE_LENGTH) {
    const over = length - MAX_MESSAGE_LENGTH;
    return {
      over: true,
      message: `${formatCount(over)} ${over === 1 ? 'character' : 'characters'} over the ${formatCount(MAX_MESSAGE_LENGTH)} limit`,
    };
  }
  return { over: false, message: `${formatCount(length)} / ${formatCount(MAX_MESSAGE_LENGTH)}` };
}

/** A text box and a primary button: the new-thread composer and the reply box. ⌘/Ctrl+Enter sends. */
export function Composer({
  name,
  placeholder,
  submitLabel,
  initial = '',
  autoFocus,
  maxRows = 8,
  onSubmit,
  onCancel,
  onTextChange,
  uploadAsset = (file) => new HttpAssetClient().upload(file, file.name, file.type || 'application/octet-stream'),
}: {
  name: string;
  placeholder: string;
  submitLabel: string;
  initial?: string;
  autoFocus?: boolean;
  maxRows?: number;
  onSubmit: (body: string, sources: CommentSource[]) => Promise<boolean>;
  onCancel?: () => void;
  onTextChange?: (text: string) => void;
  uploadAsset?: (file: File) => Promise<import('../../contracts/assets').Asset>;
}) {
  const [text, setTextState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState<Extract<CommentSource, { type: 'file' }>[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const uploading = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const attach = async (files: File[]) => {
    if (uploading.current) return;
    setUploadError(null);
    if (files.some((file) => file.size > 6000000) || attachments.length + files.length > 10) {
      setUploadError('Attach up to 10 files, 6 MB each.');
      return;
    }
    uploading.current = true;
    setReading(true);
    try {
      const added = await Promise.all(
        files.map(async (file) => {
          const asset = await uploadAsset(file);
          return {
            type: 'file' as const,
            name: file.name,
            mediaType: file.type || 'application/octet-stream',
            size: file.size,
            asset,
          };
        }),
      );
      setAttachments((current) => [...current, ...added]);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Could not read the attachment.');
    } finally {
      uploading.current = false;
      setReading(false);
    }
  };
  const setText = (value: string) => {
    setTextState(value);
    onTextChange?.(value);
  };
  const empty = text.trim().length === 0 && attachments.length === 0;
  const hint = lengthHint(text);
  const tooLong = !!hint?.over;
  const hintId = useId();
  const submit = () => {
    if (empty || tooLong || busy || reading) return;
    setUploadError(null);
    setBusy(true);
    void onSubmit(text.trim() || attachments.map((file) => file.name).join(', '), attachments)
      .then((ok) => {
        if (ok) {
          setText('');
          setAttachments([]);
        }
      })
      .catch((error: unknown) => {
        setUploadError(error instanceof Error ? error.message : 'Could not send the message.');
      })
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Input>
        <Form.Textarea
          aria-label={placeholder}
          placeholder={placeholder}
          value={text}
          minRows={2}
          maxRows={maxRows}
          autoFocus={autoFocus}
          data-storyfeedback-composer={name}
          aria-invalid={tooLong || undefined}
          aria-describedby={hint ? hintId : undefined}
          onChange={(event) => setText(event.target.value)}
          onPaste={(event) => {
            const images = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'));
            if (images.length && !reading && !busy) {
              event.preventDefault();
              void attach(images);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit();
            }
          }}
        />
        {attachments.length > 0 && (
          <Attachments>
            {attachments.map((file, index) => (
              <div key={index}>
                {/^image\/(png|jpeg|gif|webp|avif)$/.test(file.mediaType) ? (
                  <img src={new AssetReference(file.asset).url} alt={file.name} />
                ) : (
                  <span title={file.name}>{file.name}</span>
                )}
                <Button
                  variant="ghost"
                  size="small"
                  padding="small"
                  ariaLabel={`Remove ${file.name}`}
                  disabled={busy || reading}
                  onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))}
                >
                  <CloseIcon />
                </Button>
              </div>
            ))}
          </Attachments>
        )}
      </Input>
      {uploadError && <Muted role="alert">{uploadError}</Muted>}
      <Actions>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void attach([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
        <Button
          variant="ghost"
          size="small"
          padding="small"
          ariaLabel="Upload files"
          tooltip="Upload files"
          disabled={busy || reading}
          onClick={() => fileInput.current?.click()}
        >
          <PaperClipIcon />
        </Button>
        <span style={{ flex: 1 }} />
        {hint && (
          <Count id={hintId} data-storyfeedback-length={name} data-over={hint.over ? '' : undefined} aria-live="polite">
            {hint.message}
          </Count>
        )}
        {onCancel && (
          <Button variant="ghost" size="small" ariaLabel={false} data-storyfeedback-cancel={name} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          variant="solid"
          size="small"
          ariaLabel={false}
          disabled={empty || tooLong || busy || reading}
          data-storyfeedback-submit={name}
          onClick={submit}
        >
          {submitLabel}
        </Button>
      </Actions>
    </>
  );
}
