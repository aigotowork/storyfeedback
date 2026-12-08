export const STORYFEEDBACK_ERROR_CODES = [
  'NOT_FOUND',
  'ALREADY_EXISTS',
  'INVALID_INPUT',
  'INVALID_FILE',
  'CONFLICT',
  'UNKNOWN_OPERATION',
  'INTERNAL',
  'FORBIDDEN',
] as const;
export type StoryfeedbackErrorCode = (typeof STORYFEEDBACK_ERROR_CODES)[number];

/** A transport-independent application failure with machine-readable details. */
export class StoryfeedbackError extends Error {
  constructor(
    readonly code: StoryfeedbackErrorCode,
    message: string,
    readonly errors: string[] = [],
  ) {
    super(errors.length ? `${message}\n${errors.join('\n')}` : message);
    this.name = 'StoryfeedbackError';
  }
}
