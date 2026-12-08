/** An error an assistant may see. Messages are written for the assistant and never contain secrets. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new ApiError(404, "not_found", `${what} not found.`);
export const invalid = (message: string, details?: unknown) => new ApiError(400, "invalid_request", message, details);
