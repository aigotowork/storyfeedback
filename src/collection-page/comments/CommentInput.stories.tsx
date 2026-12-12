import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';
import { Composer, ComposerCard } from './thread-ui';
import { StorybookThemeProvider } from '../../ui-theme';

const meta = {
  component: Composer,
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <ComposerCard>
          <Story />
        </ComposerCard>
      </StorybookThemeProvider>
    ),
  ],
  args: {
    name: 'thread',
    placeholder: 'Add a comment…',
    submitLabel: 'Comment',
    onSubmit: fn(async () => true),
    onCancel: fn(),
    uploadAsset: fn(async (file: File) => ({
      id: file.type === 'image/png' ? '1765514718587.png' : '1765514718588.txt',
      name: file.name,
      mediaType: file.type,
      size: file.size,
      location: { type: 'remote' as const, url: `https://example.com/${file.name}` },
    })),
  },
} satisfies Meta<typeof Composer>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {};
export const Upload: Story = {
  play: async ({ canvas, canvasElement, userEvent, args }) => {
    const file = new File(['Design notes'], 'design.txt', { type: 'text/plain' });
    await userEvent.upload(canvasElement.querySelector('input[type="file"]') as HTMLInputElement, file);
    await expect(canvas.getByText('design.txt')).toBeVisible();
    await userEvent.click(canvas.getByText('Comment'));
    await expect(args.onSubmit).toHaveBeenCalledWith('design.txt', [
      expect.objectContaining({
        type: 'file',
        name: 'design.txt',
        mediaType: 'text/plain',
        asset: expect.objectContaining({ id: '1765514718588.txt' }),
      }),
    ]);
  },
};
export const PasteImage: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole('textbox'));
    const clipboard = new DataTransfer();
    clipboard.items.add(
      new File(
        [
          Uint8Array.from(
            atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHr8AAAAASUVORK5CYII='),
            (char) => char.charCodeAt(0),
          ),
        ],
        'pasted.png',
        { type: 'image/png' },
      ),
    );
    await userEvent.paste(clipboard);
    await expect(canvas.getByRole('img', { name: 'pasted.png' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Remove pasted.png' }));
    await expect(canvas.queryByRole('img')).not.toBeInTheDocument();
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};
