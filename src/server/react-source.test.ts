import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { expect, it } from 'vitest';
import { reactSourcePlugin } from './react-source';

it('records component declarations at their original 1-based TSX line and column', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'storyfeedback-react-source-')));
  const source = [
    'type Props = {',
    '  title: string;',
    '  disabled?: boolean;',
    '};',
    '',
    'export function Control(',
    '  { title }: Props,',
    ') {',
    '  return <button>',
    '    {title}',
    '  </button>;',
    '}',
    '',
    'export const Panel = (props: Props) => <Control {...props} />;',
  ].join('\n');
  await writeFile(join(root, 'Control.tsx'), source);
  const server = await createServer({
    root,
    configFile: false,
    plugins: [reactSourcePlugin()],
    server: { middlewareMode: true, watch: null, ws: false, fs: { allow: [root] } },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const result = await server.transformRequest('/Control.tsx');
    expect(result?.code).toContain('"fileName":"./Control.tsx","lineNumber":6,"columnNumber":8');
    expect(result?.code).toContain('"fileName":"./Control.tsx","lineNumber":14,"columnNumber":8');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
