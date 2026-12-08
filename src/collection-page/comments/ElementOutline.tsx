import React, { useEffect, useState } from 'react';
import { styled } from 'storybook/theming/emotion';
import { accessibleName, roleOf } from './element-target';
import { componentNames } from './element-snapshot';
import { ListUnorderedIcon } from '@storybook/icons';

export interface OutlineNode {
  element: Element;
  label: string;
  children: OutlineNode[];
}

/** Rendered structure, including portals. Unnamed layout wrappers are flattened. */
export function readOutline(root: Element): OutlineNode[] {
  const visit = (element: Element): OutlineNode[] => {
    if (
      element.matches(
        'script, style, link, template, [hidden], [aria-hidden="true"], #storybook-accessibility-live-region',
      )
    )
      return [];
    if (element.ownerDocument.defaultView?.getComputedStyle(element).display === 'none') return [];
    const children = Array.from(element.children).flatMap(visit);
    const role = roleOf(element);
    const name = accessibleName(element);
    const component = element.getAttribute('data-component') ?? element.getAttribute('data-testid');
    if (!role && !component && element.children.length > 0) return children;
    if (!role && !component && !element.textContent?.trim()) return children;
    const owner = componentNames(element)[0];
    const kind =
      component ??
      (owner ? `${owner} (${role ?? element.tagName.toLowerCase()})` : (role ?? element.tagName.toLowerCase()));
    const label = [kind, name ?? element.textContent?.trim().replace(/\s+/g, ' ').slice(0, 70)]
      .filter(Boolean)
      .join(' · ');
    return [{ element, label, children }];
  };
  return Array.from(root.children).flatMap(visit);
}

const Panel = styled.aside(({ theme }) => ({
  position: 'absolute',
  top: 6,
  right: -34,
  zIndex: 3,
  pointerEvents: 'auto',
  width: 28,
  '&[data-open]': { right: 6, width: 'min(300px, calc(100% - 12px))' },
  maxHeight: 'min(420px, 90%)',
  overflow: 'auto',
  background: theme.background.content,
  color: theme.color.defaultText,
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.appBorderRadius,
  fontFamily: theme.typography.fonts.base,
  fontSize: theme.typography.size.s1,
  '& summary': { padding: 6, cursor: 'pointer' },
  '& > details > summary': { listStyle: 'none', height: 28, boxSizing: 'border-box' },
  '& > details > summary::-webkit-details-marker': { display: 'none' },
  '& ul': { listStyle: 'none', margin: 0, paddingLeft: 12 },
  '& button': {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    padding: '5px 8px',
    border: 0,
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    overflowWrap: 'anywhere',
  },
  '& button:hover, & button:focus-visible': {
    background: theme.background.hoverable,
    outline: `1px solid ${theme.color.secondary}`,
  },
}));

export function ElementOutline({
  doc,
  onHighlight,
  onSelect,
}: {
  doc: Document;
  onHighlight: (element: Element | null) => void;
  onSelect: (element: Element) => void;
}) {
  const [nodes, setNodes] = useState<OutlineNode[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let scheduled = 0;
    const update = () => {
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(() => setNodes(readOutline(doc.body)));
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(scheduled);
    };
  }, [doc, open]);
  const tree = (entries: OutlineNode[]): React.ReactNode => (
    <ul>
      {entries.map((node, index) => (
        <li key={index}>
          {node.children.length ? (
            <details>
              <summary onMouseEnter={() => onHighlight(node.element)} onMouseLeave={() => onHighlight(null)}>
                {node.label}
              </summary>
              <button type="button" onClick={() => onSelect(node.element)}>
                Comment on {node.label}
              </button>
              {tree(node.children)}
            </details>
          ) : (
            <button
              type="button"
              onMouseEnter={() => onHighlight(node.element)}
              onMouseLeave={() => onHighlight(null)}
              onFocus={() => onHighlight(node.element)}
              onBlur={() => onHighlight(null)}
              onClick={() => onSelect(node.element)}
            >
              {node.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <Panel
      aria-label="Story outline"
      data-open={open ? '' : undefined}
      onClick={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
    >
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary aria-label="Outline · select to comment" title="Outline · select to comment">
          <ListUnorderedIcon aria-hidden />
        </summary>
        <p style={{ margin: '0 8px 8px' }}>
          Rendered structure · component names where available. Hover to locate; select to comment.
        </p>
        {nodes.length ? tree(nodes) : <p style={{ margin: 8 }}>No rendered elements</p>}
      </details>
    </Panel>
  );
}
