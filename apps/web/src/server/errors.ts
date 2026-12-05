import type { ApiErrorCode } from "@sketchdoc/core/contracts";

/** Domain error carrying an HTTP status and a stable error code. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what: string) => new AppError(404, "NOT_FOUND", `${what} not found`);
export const forbidden = (message = "You do not have permission to access this resource") =>
  new AppError(403, "FORBIDDEN", message);
export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, "BAD_REQUEST", message, details);
export const conflict = (message: string, details?: unknown) =>
  new AppError(409, "CONFLICT", message, details);
