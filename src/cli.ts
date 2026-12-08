import { Command, CommanderError, InvalidArgumentError } from 'commander';
import {
  StoryfeedbackClient,
  HttpTransport,
  contractDocument,
  operations,
  type Operation,
  type OperationInput,
  type OperationContext,
} from './sdk';
import { AssetMigration } from './server/migrate-assets';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { HttpAssetClient } from './assets-client';
import { configPath, readConfig, resolveUrl, validateUrl, writeConfig } from './cli-config';
import overview from '../docs/usage/README.md';
import quickstart from '../docs/usage/agent-quickstart.md';
import setup from '../docs/usage/setup.md';
import cli from '../docs/usage/cli.md';
import scenarios from '../docs/usage/scenarios.md';
import review from '../docs/usage/review-ui.md';
import integrations from '../docs/usage/integrations.md';
import troubleshooting from '../docs/usage/troubleshooting.md';
import audit from '../docs/usage/workflow-audit.md';

const guides = { overview, quickstart, setup, cli, scenarios, review, integrations, troubleshooting, audit };

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new InvalidArgumentError('Expected valid JSON. Quote the entire JSON argument.');
  }
}

export async function runCli(args: string[], output: (text: string) => void = console.log): Promise<void> {
  const printJson = (value: unknown) => output(JSON.stringify(value, null, 2));
  const program = new Command()
    .name('storyfeedback')
    .description('Storyfeedback collections, discussions and assets. Start with: storyfeedback usage')
    .exitOverride()
    .configureOutput({ writeOut: (text) => output(text.trimEnd()), writeErr: () => {} });

  const config = program
    .command('config')
    .description('Manage cwd/.local/config/storyfeedback.json; values are JSON or plain text');

  config
    .command('set')
    .description('Set a key, preserving other keys; example: storyfeedback config set url "http://localhost:6006"')
    .argument('<key>', 'Config key')
    .argument('<value>', 'Plain text or JSON value (quote values containing spaces)')
    .action(async (key: string, value: string) => {
      if (!key.trim()) throw new InvalidArgumentError('Config key must not be empty.');
      let parsed: unknown = value;
      if (key === 'url') {
        parsed = validateUrl(value);
      } else {
        try {
          parsed = JSON.parse(value);
        } catch {
          // Plain text values need no JSON quoting.
        }
      }
      await writeConfig({ ...(await readConfig()), [key]: parsed });
      output(`Set ${key} in ${configPath()}`);
    });

  config
    .command('get')
    .description('Print a saved value')
    .argument('<key>', 'Config key')
    .action(async (key: string) => {
      const values = await readConfig();
      if (!Object.hasOwn(values, key)) throw new Error(`Config key "${key}" is not set in ${configPath()}.`);
      const value = values[key];
      if (typeof value === 'string') output(value);
      else printJson(value);
    });

  config
    .command('list')
    .description('Print saved config as JSON')
    .action(async () => printJson(await readConfig()));

  config
    .command('unset')
    .description('Remove a key, preserving other keys')
    .argument('<key>', 'Config key')
    .action(async (key: string) => {
      const values = await readConfig();
      if (!Object.hasOwn(values, key)) {
        output(`Config key "${key}" is not set.`);
        return;
      }
      delete values[key];
      await writeConfig(values);
      output(`Unset ${key} in ${configPath()}`);
    });

  program
    .command('usage')
    .description('Print an embedded usage guide; defaults to the complete Agent quickstart')
    .argument('[topic]', `Guide: ${Object.keys(guides).join(', ')}`, 'quickstart')
    .action((topic: string) => {
      if (!Object.hasOwn(guides, topic))
        throw new InvalidArgumentError(`Unknown guide ${topic}. Choose: ${Object.keys(guides).join(', ')}`);
      output(guides[topic as keyof typeof guides]);
    });

  program
    .command('contract')
    .description('Print the complete operation JSON Schema catalog')
    .action(() => {
      printJson(contractDocument());
    });

  program
    .command('upload')
    .description('Upload raw file bytes and return an asset reference; does not create a message')
    .argument('<file>', 'File to upload')
    .argument('[media-type]', 'Actual media type', 'application/octet-stream')
    .option('--url <url>', 'Storybook URL (default: cwd config url, then http://127.0.0.1:6006)')
    .action(async (file: string, mediaType: string, options: { url?: string }) => {
      const url = await resolveUrl(options.url);
      const bytes = await readFile(file);
      printJson(await new HttpAssetClient(url).upload(new Blob([bytes]), basename(file), mediaType));
    });

  program
    .command('migrate-assets')
    .description('Migrate embedded assets and historical arrangements in a backed-up directory; stop the server first')
    .argument('<directory>', 'Collection directory')
    .action(async (directory: string) => {
      printJson({ migrated: await new AssetMigration(resolve(directory)).run() });
    });

  for (const [name, definition] of Object.entries(operations)) {
    program
      .command(name)
      .description(definition.description)
      .argument('[input]', 'Operation input as JSON; inspect fields with storyfeedback contract', parseJson, {})
      .option('--url <url>', 'Storybook URL (default: cwd config url, then http://127.0.0.1:6006)')
      .option('--context <json>', 'JSON: expectedRevision and/or requestId', parseJson)
      .action(async (input: unknown, options: { url?: string; context?: unknown }) => {
        const url = await resolveUrl(options.url);
        printJson(
          await new StoryfeedbackClient(new HttpTransport(url)).execute(
            name as Operation,
            (name === 'list' ? undefined : input) as OperationInput<Operation>,
            options.context as OperationContext | undefined,
          ),
        );
      });
  }

  try {
    await program.parseAsync(args.length ? args : ['--help'], { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError && error.exitCode === 0) return;
    throw error;
  }
}
