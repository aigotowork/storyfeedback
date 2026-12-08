import React, { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';
import { ElementOutline } from './ElementOutline';
import { StorybookThemeProvider } from '../../ui-theme';

const meta = {
  component: Example,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <Story />
      </StorybookThemeProvider>
    ),
  ],
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

function Example({ empty = false, onSelect }: { empty?: boolean; onSelect: (element: Element) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  return (
    <div style={{ position: 'relative', width: 400, height: 360 }}>
      <iframe
        ref={frame}
        title="Outline fixture"
        srcDoc={
          empty
            ? '<body></body>'
            : '<main><h1>Account</h1><button>Save changes</button><input type="checkbox" aria-label="Enabled" checked></main><section role="dialog" aria-label="Confirm"><button>Confirm save</button></section>'
        }
        onLoad={() => setDoc(frame.current?.contentDocument ?? null)}
      />
      {doc && <ElementOutline doc={doc} onHighlight={() => {}} onSelect={onSelect} />}
    </div>
  );
}

export const Structure: Story = {
  args: { onSelect: fn() },
  render: (args) => <Example onSelect={args.onSelect} />,
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(await canvas.findByLabelText('Outline · select to comment'));
    await userEvent.click(await canvas.findByText('main · AccountSave changes'));
    await userEvent.click(await canvas.findByRole('button', { name: 'button · Save changes' }));
    await expect(args.onSelect).toHaveBeenCalled();
  },
};

export const Empty: Story = {
  args: { onSelect: fn() },
  render: (args) => <Example empty onSelect={args.onSelect} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByLabelText('Outline · select to comment'));
    await expect(await canvas.findByText('No rendered elements')).toBeVisible();
  },
};
