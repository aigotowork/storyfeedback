import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { MessageSources } from './MessageSources';
import { StorybookThemeProvider } from '../../ui-theme';
const meta = {
  component: MessageSources,
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <div style={{ width: 300, padding: 16 }}>
          <Story />
        </div>
      </StorybookThemeProvider>
    ),
  ],
  args: {
    sources: [
      {
        type: 'document',
        title: 'Save behavior',
        markdown: '# Save behavior\nChanges apply immediately.',
        quote: 'Changes apply immediately.',
        start: 16,
        end: 42,
      },
      { type: 'react', name: 'ManagementModal', file: './src/design-system/ManagementModal.tsx' },
      { type: 'code', file: './src/stories/AccessEditor.stories.tsx' },
    ],
  },
} satisfies Meta<typeof MessageSources>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Evidence: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText('Save behavior'));
    await expect(canvas.getByText('Changes apply immediately.')).toBeVisible();
  },
};
export const Empty: Story = { args: { sources: [] } };
