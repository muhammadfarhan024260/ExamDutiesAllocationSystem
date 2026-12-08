import type { z } from 'zod';

// An error whose message is safe to show to the person using the app.
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Validate input and turn the first problem into a plain message.
export function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, result.error.issues[0].message);
  return result.data;
}

export function idParam(value: string | string[] | undefined, what = 'record'): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(404, `That ${what} was not found.`);
  return n;
}
