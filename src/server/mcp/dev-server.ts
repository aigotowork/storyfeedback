import type { IncomingMessage, ServerResponse } from 'node:http';
import { isValidHost } from 'storybook/internal/core-server';
import type { Options } from 'storybook/internal/types';
import packageJson from '../../../package.json' with { type: 'json' };
import { StoryfeedbackService } from '../../application/service';
import { collectionStoryId } from '../../collection-entry';
import { createApiHandler } from '../api';
import { createAssetHandler } from '../asset-http';
import { getCollectionStore } from '../collection-store';
import { ThreadHttpController } from '../thread-http';
import { HTTP_USAGE } from '../usage';
import { storiesFromIndex, type IndexEntry } from './format';
import { waitForIndexEntry } from './index-wait';
import { STORYFEEDBACK_MCP_ENDPOINT, createMcpRequestHandler } from './http';
import type { StoryIndex } from './tools';

/** The part of Storybook's polka app this needs. */
export interface DevServerApp {
  all(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): unknown;
}

interface StoryIndexGeneratorLike {
  getIndex(): Promise<{ entries: Record<string, IndexEntry> }>;
}

/** Mount all transports in the dev server, sharing one store and its write locks. */
export async function registerStoryfeedbackMcp(
  app: DevServerApp,
  options: Options,
  { dir }: { dir: string },
): Promise<void> {
  const core = await options.presets.apply('core', {});
  const hostOptions = {
    host: options.host,
    allowedHosts: core?.allowedHosts,
    localAddress: options.localAddress,
    networkAddress: options.networkAddress,
  };
  const store = getCollectionStore({ dir });
  app.all('/storyfeedback/usage', (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : HTTP_USAGE);
  });
  const assets = createAssetHandler(store.assets);
  app.all('/storyfeedback/assets', assets);
  app.all('/storyfeedback/assets/:id', assets);
  new ThreadHttpController(new StoryfeedbackService(store, store)).register(app);
  app.all('/storyfeedback/api', createApiHandler(store));

  const index = async () => {
    const generator = (await options.presets.apply<unknown>('storyIndexGenerator')) as StoryIndexGeneratorLike;
    return (await generator.getIndex()).entries;
  };
  const stories = async (): Promise<StoryIndex> => storiesFromIndex(await index());
  const waitForCollection = async (collectionId: string) => {
    const listed = await waitForIndexEntry(async () => Object.keys(await index()), collectionStoryId(collectionId));
    if (!listed)
      console.warn(`[addon-storyfeedback] MCP: collection "${collectionId}" is not in Storybook's index yet`);
    return listed;
  };
  app.all(
    STORYFEEDBACK_MCP_ENDPOINT,
    createMcpRequestHandler({
      store,
      stories,
      waitForCollection,
      version: packageJson.version,
      isAllowedOriginHost: (host) => isValidHost(host, hostOptions),
    }),
  );
}
