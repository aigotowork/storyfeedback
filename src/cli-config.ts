import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export const defaultUrl = 'http://127.0.0.1:6006';

export function configPath(): string {
  return resolve('.local/config/storyfeedback.json');
}

export function validateUrl(value: string): string {
  try {
    const url = new URL(value);
    if (/^https?:\/\//i.test(value) && (url.protocol === 'http:' || url.protocol === 'https:')) return value;
  } catch {
    // Report the same actionable error for malformed and unsupported URLs.
  }
  throw new Error('URL must be an absolute http:// or https:// URL.');
}

export async function readConfig(): Promise<Record<string, unknown>> {
  const path = configPath();
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`Cannot read config at ${path}: ${(error as Error).message}`);
  }
  try {
    const config: unknown = JSON.parse(text);
    if (config && typeof config === 'object' && !Array.isArray(config)) {
      return config as Record<string, unknown>;
    }
  } catch {
    // Include the path and recovery instructions below.
  }
  throw new Error(
    `Invalid config at ${path}. Fix the file to contain a JSON object, or remove it and run storyfeedback config set again.`,
  );
}

export async function writeConfig(config: Record<string, unknown>): Promise<void> {
  const path = configPath();
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, { flag: 'wx' });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

export async function resolveUrl(explicitUrl?: string): Promise<string> {
  if (explicitUrl !== undefined) return validateUrl(explicitUrl);
  const config = await readConfig();
  if (!Object.hasOwn(config, 'url')) return defaultUrl;
  if (typeof config.url !== 'string') {
    throw new Error(`Invalid url in ${configPath()}. Run storyfeedback config set url "http://localhost:6006".`);
  }
  try {
    return validateUrl(config.url);
  } catch {
    throw new Error(`Invalid url in ${configPath()}. Run storyfeedback config set url "http://localhost:6006".`);
  }
}
