import React, { useState } from 'react';

import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { styled } from 'storybook/theming/emotion';

import { withLightAndDark } from '../../stories-support';
import { StorybookThemeProvider } from '../../ui-theme';
import { StoryFrame } from './StoryFrame';
import { StoryFrameView } from './StoryFrameView';

const Stack = styled.div({ display: 'flex', flexDirection: 'column', gap: 24, padding: 16 });

const meta = {
  title: 'Addon/Story frame',
  component: StoryFrame,
  args: { storyId: 'example-button--primary', width: 320 },
} satisfies Meta<typeof StoryFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

const padded: Decorator = (Story) => (
  <div style={{ padding: 16 }}>
    <Story />
  </div>
);

/** Light and dark side by side, with room around the frame. */
const themed: Decorator[] = [padded, withLightAndDark];

/** Waits until every frame in the story has reached `status`. */
const waitForStatus = async (canvasElement: HTMLElement, status: string) =>
  waitFor(
    () => {
      const frames = [...canvasElement.querySelectorAll('[data-story-frame]')];
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of frames) expect(frame.getAttribute('data-story-frame-status')).toBe(status);
    },
    { timeout: 10000 },
  );

/** The accessible state of each frame's icon-only interaction toggle. */
const liveLabels = (canvasElement: HTMLElement) =>
  [...canvasElement.querySelectorAll('[data-story-frame-live-toggle]')].map((toggle) =>
    toggle.getAttribute('aria-checked') === 'true' ? 'Live' : 'Paused',
  );

/** Paused (the default): animations finished and paused, no interaction. */
export const Paused: Story = {
  decorators: themed,
  args: { onRemove: () => {} },
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'ready');
    await expect(liveLabels(canvasElement)).toEqual(['Paused', 'Paused']);
  },
};

/** Explicit navigation stays discoverable even when the title is truncated. */
export const OpenStory: Story = {
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <Story />
      </StorybookThemeProvider>
    ),
    padded,
  ],
  play: async ({ canvas }) => {
    const link = await canvas.findByRole('link', { name: /Open .* in Storybook/ });
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link.getAttribute('href')).toContain('example-button--primary');
  },
};

export const DesignNotes: Story = {
  parameters: {
    storyfeedback: {
      design: {
        title: 'Button design notes',
        markdown:
          '# Button\n\nUse the primary action for the main task.\n\n## Disabled state\n\nKeep the label readable and explain why the action is unavailable.',
      },
    },
  },
  args: { storyId: 'addon-story-frame--design-notes', width: 320 },
  render: () => <button type="button">Primary action</button>,
};

export const WithDesignDocument: Story = {
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <Story />
      </StorybookThemeProvider>
    ),
    padded,
  ],
  args: { storyId: 'addon-story-frame--design-notes', width: 320, commenting: true },
};

/** Live: interactive and hot-reloads. */
export const Live: Story = {
  decorators: themed,
  args: { live: true, onRemove: () => {} },
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'ready');
    await expect(canvasElement.querySelector('[data-story-frame-live]')).not.toBeNull();
    await expect(liveLabels(canvasElement)).toEqual(['Live', 'Live']);
  },
};

/** The item's note shows under the header. */
export const WithNote: Story = {
  decorators: themed,
  args: {
    storyId: 'example-header--logged-in',
    // Narrow enough that the header (and its Paused/Live switch) fits each light/dark pane.
    width: 420,
    note: 'Check the avatar spacing against the new header spec.',
    onRemove: () => {},
  },
};

/** A given height: the story scrolls inside the frame. */
export const FixedHeight: Story = {
  decorators: themed,
  args: { storyId: 'example-page--logged-out', width: 420, height: 200 },
};

/** A paused animation: the spinner stops on its last frame. */
export const PausedAnimation: Story = {
  decorators: themed,
  args: { storyId: 'addon-story-frame-animated-target--spinning' },
};

/** The story id is not in this Storybook. */
export const Missing: Story = {
  decorators: themed,
  args: { storyId: 'example-gone--no-longer-here', onRemove: () => {} },
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'missing');
    await expect(within(canvasElement).getAllByText('This story no longer exists')).toHaveLength(2);
  },
};

/** Laid out at a desktop width and drawn at a quarter of the size, as a grid card does. */
export const Scaled: Story = {
  decorators: themed,
  args: { storyId: 'example-page--logged-out', width: 1280, height: 800, scale: 0.25, onRemove: () => {} },
};

/** The states below are drawn by the view directly, so they hold still for screenshots. */
const view = {
  storyId: 'example-button--primary',
  title: 'Button / Primary',
  fullTitle: 'Example/Button › Primary',
  href: '#',
  width: 320,
  bodyHeight: 120,
  live: false,
  onLiveChange: () => {},
  onRemove: () => {},
  onRetry: () => {},
};

export const Loading: Story = {
  decorators: themed,
  render: () => <StoryFrameView {...view} status={{ kind: 'loading' }} />,
};

/** Far from the viewport: a placeholder of the same size, no iframe. */
export const Placeholder: Story = {
  decorators: themed,
  render: () => <StoryFrameView {...view} status={{ kind: 'idle' }} />,
};

export const MissingState: Story = {
  name: 'Missing (view)',
  decorators: themed,
  render: () => <StoryFrameView {...view} storyId="example-gone--no-longer-here" status={{ kind: 'missing' }} />,
};

export const ErrorState: Story = {
  name: 'Error',
  decorators: themed,
  render: () => (
    <StoryFrameView
      {...view}
      bodyHeight={160}
      status={{
        kind: 'error',
        message: 'Cannot read properties of undefined (reading "label")',
        detail: 'TypeError: Cannot read properties of undefined (reading "label")\n    at Button (Button.tsx:12:20)',
      }}
    />
  ),
};

const EXAMPLES = [
  'addon-story-frame-animated-target--spinning',
  'example-button--primary',
  'example-button--secondary',
  'example-header--logged-in',
  'example-button--large',
  'example-header--logged-out',
  'example-button--small',
];

function ManyFrames({ count }: { count: number }) {
  const [live, setLive] = useState<Record<number, boolean>>({});
  return (
    <Stack data-story-frame-list="">
      {Array.from({ length: count }, (_, index) => (
        <StoryFrame
          key={index}
          storyId={EXAMPLES[index % EXAMPLES.length]!}
          width={480}
          note={index === 0 ? 'Paused by default: this spinner should not move.' : undefined}
          live={live[index] ?? false}
          onLiveChange={(next) => setLive((current) => ({ ...current, [index]: next }))}
        />
      ))}
    </Stack>
  );
}

/**
 * Twenty frames down the page: only the frames near the viewport have an iframe; the rest are
 * same-size placeholders until scrolled to. Used by scripts/browser/checks/check-story-frame.mjs.
 */
export const Many: Story = {
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <Story />
      </StorybookThemeProvider>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  render: () => <ManyFrames count={20} />,
};
