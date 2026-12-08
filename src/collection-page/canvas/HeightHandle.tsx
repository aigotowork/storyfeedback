import React from 'react';
import { styled } from 'storybook/theming/emotion';

const Handle = styled.div(({ theme }) => ({
  position: 'absolute',
  bottom: -7,
  left: 20,
  right: 20,
  height: 12,
  cursor: 'ns-resize',
  touchAction: 'none',
  borderBottom: `2px solid ${theme.color.secondary}`,
}));

/** Vertical resizing uses canvas CSS pixels, so dragging works at every zoom level. */
export function HeightHandle({
  height,
  zoom,
  onPreview,
  onCommit,
  onDragging,
}: {
  height: () => number;
  zoom: () => number;
  onPreview: (height: number | null) => void;
  onCommit: (height: number | null) => void;
  onDragging: (dragging: boolean) => void;
}) {
  return (
    <Handle
      role="slider"
      tabIndex={0}
      aria-label="Frame height (double-click for auto height)"
      aria-orientation="vertical"
      aria-valuemin={40}
      aria-valuemax={10000}
      aria-valuenow={Math.round(height())}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={(event) => {
        if (event.key === 'Home') {
          event.preventDefault();
          onCommit(null);
          return;
        }
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        onCommit(
          Math.max(40, Math.min(10000, height() + (event.key === 'ArrowDown' ? 1 : -1) * (event.shiftKey ? 100 : 10))),
        );
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const handle = event.currentTarget;
        const origin = event.clientY;
        const initial = height();
        const scale = zoom();
        let next = initial;
        handle.setPointerCapture(event.pointerId);
        onDragging(true);
        const move = (pointer: PointerEvent) => {
          next = Math.max(40, Math.min(10000, Math.round(initial + (pointer.clientY - origin) / scale)));
          onPreview(next);
        };
        const finish = (commit: boolean) => {
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', cancel);
          document.removeEventListener('keydown', key, true);
          onPreview(null);
          onDragging(false);
          if (commit && next !== initial) onCommit(next);
        };
        const up = (pointer: PointerEvent) => {
          if (pointer.pointerId === event.pointerId) finish(true);
        };
        const cancel = (pointer: PointerEvent) => {
          if (pointer.pointerId === event.pointerId) finish(false);
        };
        const key = (keyboard: KeyboardEvent) => {
          if (keyboard.key !== 'Escape') return;
          keyboard.preventDefault();
          keyboard.stopPropagation();
          finish(false);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', cancel);
        document.addEventListener('keydown', key, true);
      }}
    />
  );
}
