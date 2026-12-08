import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AssetRepository } from '../application/assets';
import { MAX_ASSET_BYTES } from '../contracts/assets';
import { StoryfeedbackError } from '../contracts/errors';
import { originAllowed } from './mcp/http';

export function createAssetHandler(repository: AssetRepository, allowedHost: (host: string) => boolean) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    try {
      if (!originAllowed(request.headers.origin, allowedHost)) {
        response.writeHead(403).end();
        return;
      }
      if (request.method === 'POST' && request.url?.split('?')[0] === '/storyfeedback/assets') {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of request) {
          const bytes = Buffer.from(chunk);
          size += bytes.length;
          if (size > MAX_ASSET_BYTES) throw new StoryfeedbackError('INVALID_INPUT', 'Files must be at most 6 MB');
          chunks.push(bytes);
        }
        const name = decodeURIComponent(String(request.headers['x-storyfeedback-file-name'] ?? 'attachment'));
        const asset = await repository.put(
          Buffer.concat(chunks),
          name,
          request.headers['content-type'] ?? 'application/octet-stream',
        );
        response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(asset));
        return;
      }
      if (request.method !== 'GET') {
        response.writeHead(405).end();
        return;
      }
      const id = request.url?.split('?')[0]?.split('/').at(-1) ?? '';
      const asset = await repository.get(id);
      const bytes = await repository.read(id);
      response
        .writeHead(200, {
          'content-type': asset.mediaType,
          'content-length': bytes.length,
          'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(asset.name)}`,
          'x-content-type-options': 'nosniff',
          'content-security-policy': "sandbox; default-src 'none'",
          'cache-control': 'public, max-age=31536000, immutable',
        })
        .end(bytes);
    } catch (error) {
      const code = error instanceof StoryfeedbackError ? error.code : 'INVALID_INPUT';
      response
        .writeHead(code === 'NOT_FOUND' ? 404 : 400, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: { code, message: error instanceof Error ? error.message : String(error) } }));
    }
  };
}
