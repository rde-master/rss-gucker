import { z } from 'zod';
import { AppError } from './errors.js';

export class ValidationError extends AppError {
  constructor(public readonly details: { path: string; message: string }[]) {
    super(400, details[0]?.message ?? 'Ungültige Eingabe', 'validation');
    this.name = 'ValidationError';
  }
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw new ValidationError(
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.code === 'invalid_type' ? 'Ungültige oder fehlende Angabe' : issue.message,
      })),
    );
  }
  return result.data;
}

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });
