import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn, expect } from 'storybook/test';
import { DesignDocument } from './DesignDocument';
import { StorybookThemeProvider } from '../../ui-theme';

const meta = {
  component: DesignDocument,
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <div style={{ position: 'relative', width: 1, height: 600 }}>
          <Story />
        </div>
      </StorybookThemeProvider>
    ),
  ],
  args: {
    value: {
      title: 'Capability editor · design notes',
      markdown:
        '# Capability editor\n\nChanges apply immediately to the current employee.\n\n## Save behavior\n\n- Preserve inherited defaults.\n- Show the effective capabilities before saving.\n\n> Closing the dialog must not discard saved changes.',
    },
    commenting: true,
    onClose: fn(),
    onQuote: fn(),
  },
} satisfies Meta<typeof DesignDocument>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Reading: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await expect(canvas.getByRole('heading', { name: 'Capability editor' })).toBeVisible();
    const paragraph = canvas.getByText('Changes apply immediately to the current employee.');
    const range = paragraph.ownerDocument.createRange();
    range.selectNodeContents(paragraph);
    const selection = paragraph.ownerDocument.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    await userEvent.click(canvas.getByRole('button', { name: 'Quote selected design text' }));
    await expect(args.onQuote).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'document', quote: 'Changes apply immediately to the current employee.' }),
    );
  },
};
export const InteractionMode: Story = {
  args: { commenting: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Quote selected design text' })).toBeDisabled();
  },
};
