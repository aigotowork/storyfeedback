import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { operations, type Operation } from '../../contracts/operations';
import { StoryfeedbackService } from '../../application/service';
import { commandContextSchema } from '../../contracts/context';
import type { CollectionStore } from '../collection-store';
import { StoryfeedbackError } from '../../contracts/errors';

/** MCP tool definitions and execution are generated directly from the operation contract. */
export function registerContractTools(server: McpServer, store: CollectionStore): void {
  const service = new StoryfeedbackService(store, store);
  for (const [name, definition] of Object.entries(operations)) {
    server.registerTool(
      name,
      {
        description: definition.description,
        inputSchema: z.object({
          input: definition.input instanceof z.ZodVoid ? z.object({}).optional() : definition.input,
          context: commandContextSchema.optional(),
        }),
        outputSchema: z.object({ result: definition.output }),
        annotations: {
          readOnlyHint: definition.effect === 'read',
          destructiveHint: definition.effect === 'delete',
          openWorldHint: false,
        },
      },
      async ({ input, context }) => {
        try {
          const result = await service.execute(
            name as Operation,
            name === 'list' ? undefined : (input as never),
            context,
          );
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result) }],
            structuredContent: { result },
          };
        } catch (error) {
          const failure =
            error instanceof StoryfeedbackError
              ? error
              : new StoryfeedbackError('INTERNAL', error instanceof Error ? error.message : String(error));
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify({
                  error: { code: failure.code, message: failure.message, details: failure.errors },
                }),
              },
            ],
          };
        }
      },
    );
  }
}
