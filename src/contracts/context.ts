import { z } from 'zod';

export const commandContextSchema = z.strictObject({
  expectedRevision: z.number().int().nonnegative().optional(),
  requestId: z.string().min(1).max(200).optional(),
});

export type CommandContext = z.infer<typeof commandContextSchema>;
