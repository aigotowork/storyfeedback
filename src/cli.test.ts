import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCli } from './cli';
import { configPath, defaultUrl, readConfig, resolveUrl, validateUrl } from './cli-config';

// The CLI build embeds Markdown as text; Vitest does not use the build's text loader.
vi.mock('../docs/usage/README.md', () => ({ default: 'overview' }));
vi.mock('../docs/usage/agent-quickstart.md', () => ({ default: 'quickstart' }));
vi.mock('../docs/usage/setup.md', () => ({ default: 'setup' }));
vi.mock('../docs/usage/cli.md', () => ({ default: 'cli' }));
vi.mock('../docs/usage/scenarios.md', () => ({ default: 'scenarios' }));
vi.mock('../docs/usage/review-ui.md', () => ({ default: 'review' }));
vi.mock('../docs/usage/integrations.md', () => ({ default: 'integrations' }));
vi.mock('../docs/usage/troubleshooting.md', () => ({ default: 'troubleshooting' }));
vi.mock('../docs/usage/workflow-audit.md', () => ({ default: 'audit' }));

const assetUpload = vi.hoisted(() => vi.fn().mockResolvedValue({ id: 'uploaded' }));
const assetClient = vi.hoisted(() => vi.fn());
vi.mock('./assets-client', () => ({
  HttpAssetClient: class {
    constructor(url: string) {
      assetClient(url);
    }
    upload = assetUpload;
  },
}));

let directory: string;
let output: ReturnType<typeof vi.fn<(text: string) => void>>;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'storyfeedback-cli-'));
  vi.spyOn(process, 'cwd').mockReturnValue(directory);
  output = vi.fn<(text: string) => void>();
  assetClient.mockClear();
  assetUpload.mockClear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

describe('CLI config', () => {
  it('creates cwd config and supports typed set, get, list and unset without losing unrelated keys', async () => {
    await runCli(['config', 'set', 'url', 'https://example.com/storybook'], output);
    expect(configPath()).toBe(join(directory, '.local/config/storyfeedback.json'));
    await runCli(['config', 'set', 'options', '{"enabled":true}'], output);
    await runCli(['config', 'set', 'label', 'team review'], output);
    await runCli(['config', 'get', 'url'], output);
    expect(output).toHaveBeenLastCalledWith('https://example.com/storybook');
    await runCli(['config', 'get', 'options'], output);
    expect(JSON.parse(output.mock.lastCall![0])).toEqual({ enabled: true });
    await runCli(['config', 'unset', 'url'], output);
    await runCli(['config', 'list'], output);
    expect(JSON.parse(output.mock.lastCall![0])).toEqual({ options: { enabled: true }, label: 'team review' });
    expect(await readdir(join(directory, '.local/config'))).toEqual(['storyfeedback.json']);
  });

  it('lists missing config as empty, reports missing keys, and leaves unset missing keys alone', async () => {
    await runCli(['config', 'list'], output);
    expect(output).toHaveBeenLastCalledWith('{}');
    await expect(runCli(['config', 'get', 'url'], output)).rejects.toThrow('not set');
    await runCli(['config', 'unset', 'url'], output);
    await expect(readFile(configPath())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['broken JSON', '[]', 'null', '42'])('reports malformed config without overwriting it: %s', async (text) => {
    await mkdir(join(directory, '.local/config'), { recursive: true });
    await writeFile(configPath(), text);
    await expect(runCli(['config', 'set', 'url', 'http://localhost:6007'], output)).rejects.toThrow('Fix the file');
    await expect(readConfig()).rejects.toThrow(configPath());
    expect(await readFile(configPath(), 'utf8')).toBe(text);
  });

  it.each(['ftp://example.com', 'example.com', 'garbage', 'http://', 'http:example.com'])(
    'rejects invalid URL %s',
    async (url) => {
      expect(() => validateUrl(url)).toThrow('http:// or https://');
      await expect(runCli(['config', 'set', 'url', url], output)).rejects.toThrow('http:// or https://');
      await expect(resolveUrl(url)).rejects.toThrow('http:// or https://');
    },
  );

  it('selects explicit URL, then saved URL, then port 6006', async () => {
    expect(await resolveUrl()).toBe(defaultUrl);
    await runCli(['config', 'set', 'url', 'http://localhost:7000'], output);
    expect(await resolveUrl()).toBe('http://localhost:7000');
    expect(await resolveUrl('https://example.com')).toBe('https://example.com');
    await writeFile(configPath(), '{"url":false}');
    await expect(resolveUrl()).rejects.toThrow('config set url');
  });
});

describe('remote CLI commands', () => {
  it('preserves operation JSON input and context when sending a request', async () => {
    const request = vi.fn().mockRejectedValue(new Error('request captured'));
    vi.stubGlobal('fetch', request);
    await expect(runCli(['get', '{"id":"example"}', '--context', '{"expectedRevision":2}'], output)).rejects.toThrow(
      'request captured',
    );
    expect(JSON.parse(request.mock.calls[0]![1].body)).toEqual({
      operation: 'get',
      input: { id: 'example' },
      context: { expectedRevision: 2 },
    });
  });

  it('uses config and --url for operations, preserving JSON input and --context', async () => {
    const request = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ result: { collections: [], invalid: [] } })));
    vi.stubGlobal('fetch', request);
    await runCli(['config', 'set', 'url', 'http://localhost:7000'], output);
    await runCli(['list', '{}', '--context', '{"requestId":"test"}'], output);
    expect(String(request.mock.calls[0]![0])).toBe('http://localhost:7000/storyfeedback/api');
    expect(JSON.parse(request.mock.calls[0]![1].body)).toEqual({ operation: 'list', context: { requestId: 'test' } });
    request.mockResolvedValue(new Response(JSON.stringify({ result: { collections: [], invalid: [] } })));
    await runCli(['list', '--url', 'https://example.com'], output);
    expect(String(request.mock.calls[1]![0])).toBe('https://example.com/storyfeedback/api');
  });

  it('uses upload <file> [media-type] --url and the configured URL', async () => {
    const file = join(directory, 'image.png');
    await writeFile(file, 'bytes');
    await runCli(['config', 'set', 'url', 'http://localhost:7000'], output);
    await runCli(['upload', file], output);
    expect(assetClient).toHaveBeenLastCalledWith('http://localhost:7000');
    expect(assetUpload).toHaveBeenLastCalledWith(expect.any(Blob), 'image.png', 'application/octet-stream');
    await runCli(['upload', file, 'image/png', '--url', 'https://example.com'], output);
    expect(assetClient).toHaveBeenLastCalledWith('https://example.com');
    expect(assetUpload).toHaveBeenLastCalledWith(expect.any(Blob), 'image.png', 'image/png');
  });

  it('documents named URL and context options in help', async () => {
    await runCli(['list', '--help'], output);
    expect(output.mock.lastCall![0]).toContain('--context <json>');
    expect(output.mock.lastCall![0]).toContain('--url <url>');
    expect(output.mock.lastCall![0]).not.toContain('[url]');
  });
});
