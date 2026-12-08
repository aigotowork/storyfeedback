import React, { useEffect, useRef, useState } from 'react';
import { layoutComponents, type ReactComponent } from './react-components';
import { styled } from 'storybook/theming/emotion';
import { measureFrame, visibleLayerRect } from './story-dom';
import type { Rect } from './frame-geometry';

/** An external overlay keeps application CSS and pseudo-elements untouched. */
const Label = styled.button(({ theme }) => ({
  pointerEvents: 'auto',
  position: 'absolute',
  left: 0,
  top: 0,
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  padding: '2px 5px',
  fontFamily: theme.typography.fonts.base,
  fontSize: 10,
  lineHeight: '14px',
  color: theme.color.lightest,
  background: theme.color.secondary,
  border: 0,
  borderRadius: 3,
  cursor: 'pointer',
  boxShadow: '0 1px 3px #0002',
  '&:focus-visible': { outline: `2px solid ${theme.color.secondary}`, outlineOffset: 2 },
}));

const ComponentBox = styled.div(({ theme }) => ({
  position: 'absolute',
  outline: `1px dashed ${theme.color.secondary}99`,
  outlineOffset: -1,
  '&[data-selected]': { outline: `2px solid ${theme.color.secondary}` },
}));

const EmptyState = styled.span(({ theme }) => ({
  background: theme.background.content,
  color: theme.color.defaultText,
}));

export function ComponentLayout({
  iframe,
  onAddStory,
}: {
  iframe: HTMLIFrameElement;
  onAddStory?: (storyId: string) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [entries, setEntries] = useState<{ component: ReactComponent; rect: Rect }[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const doc = iframe.contentDocument;
    if (!doc) return;
    let scheduled = 0;
    const update = () => {
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(() =>
        setEntries(
          layoutComponents(doc).flatMap((component) => {
            return component.elements.flatMap((element) => {
              if (!layer.current) return [];
              const rect = visibleLayerRect(element, measureFrame(iframe, layer.current), layer.current);
              return rect.width && rect.height ? [{ component, rect }] : [];
            });
          }),
        ),
      );
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true });
    const resize = new ResizeObserver(update);
    resize.observe(iframe);
    doc.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      resize.disconnect();
      doc.removeEventListener('scroll', update, true);
      cancelAnimationFrame(scheduled);
    };
  }, [iframe]);
  const doc = iframe.contentDocument;
  const preview = (
    doc?.defaultView as unknown as {
      __STORYBOOK_PREVIEW__?: {
        storyStoreValue?: { storyIndex?: { entries?: Record<string, { id: string; title: string; name: string }> } };
      };
    }
  )?.__STORYBOOK_PREVIEW__;
  const stories = Object.values(preview?.storyStoreValue?.storyIndex?.entries ?? {});
  return (
    <div
      ref={layer}
      aria-label="Component layout"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 2 }}
    >
      {entries.map(({ component, rect }, index) => (
        <ComponentBox
          key={index}
          data-selected={selected === component.name ? '' : undefined}
          style={{
            position: 'absolute',
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }}
        >
          <Label
            type="button"
            title={`${component.name} · Double-click to add its default story`}
            onClick={(event) => {
              event.stopPropagation();
              component.elements[0]?.scrollIntoView({ block: 'nearest' });
              setSelected(component.name);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              const matches = stories.filter((story) => story.title.split('/').at(-1) === component.name);
              const story = matches.find((story) => story.name === 'Default') ?? matches[0];
              if (story) onAddStory?.(story.id);
            }}
          >
            {component.name}
          </Label>
        </ComponentBox>
      ))}
      {!entries.length && <EmptyState>No React component source metadata available</EmptyState>}
    </div>
  );
}
