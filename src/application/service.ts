import { operations, type Operation, type OperationInput, type OperationOutput } from '../contracts/operations';
import { StoryfeedbackError } from '../contracts/errors';
import type { CollectionRepository, PreviewObservations } from './repository';
import { CollectionCommands } from './commands';
import { commandContextSchema, type CommandContext } from '../contracts/context';
import { CollectionEditError } from '../collection-file';
import { z } from 'zod';

export type OperationContext = CommandContext;
export interface StoryfeedbackTransport {
  execute<K extends Operation>(
    operation: K,
    input: OperationInput<K>,
    context?: OperationContext,
  ): Promise<OperationOutput<K>>;
}

/** Every transport executes exactly this validated application boundary. */
export class StoryfeedbackService implements StoryfeedbackTransport {
  constructor(
    private readonly repository: CollectionRepository,
    private readonly observations: PreviewObservations,
  ) {}
  async execute<K extends Operation>(
    name: K,
    input: OperationInput<K>,
    context: OperationContext = {},
  ): Promise<OperationOutput<K>> {
    if (!Object.hasOwn(operations, name))
      throw new StoryfeedbackError('UNKNOWN_OPERATION', `Unknown operation ${name}`);
    const definition = operations[name];
    const validatedContext = commandContextSchema.safeParse(context);
    if (!validatedContext.success) throw new StoryfeedbackError('INVALID_INPUT', 'Invalid command context');
    const parsed = definition.input.safeParse(input);
    if (!parsed.success)
      throw new StoryfeedbackError(
        'INVALID_INPUT',
        'Invalid operation input',
        parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      );
    const fingerprint = JSON.stringify({ operation: name, input: parsed.data }, (_key, value: unknown) => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
      const record = value as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    });
    let result: unknown;
    try {
      const commands = new CollectionCommands(this.repository, this.observations, {
        ...validatedContext.data,
        fingerprint,
      });
      const method = commands.handlers[name] as (args: unknown) => Promise<unknown>;
      result = await method(parsed.data);
    } catch (error) {
      if (error instanceof CollectionEditError) throw new StoryfeedbackError(error.code, error.message);
      if (error instanceof z.ZodError)
        throw new StoryfeedbackError(
          'INVALID_INPUT',
          'The change would make the collection invalid',
          error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        );
      throw error;
    }
    const output = definition.output.safeParse(result);
    if (!output.success)
      throw new StoryfeedbackError(
        'INTERNAL',
        'Operation returned an invalid result',
        output.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      );
    return output.data as OperationOutput<K>;
  }
}
