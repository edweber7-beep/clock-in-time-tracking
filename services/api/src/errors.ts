export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function badRequest(message: string, details?: unknown): HttpError {
  return new HttpError(400, message, "bad_request", details);
}

export function unauthorized(message = "Unauthorized"): HttpError {
  return new HttpError(401, message, "unauthorized");
}

export function forbidden(message = "Forbidden", details?: unknown): HttpError {
  return new HttpError(403, message, "forbidden", details);
}

export function notFound(message = "Not found"): HttpError {
  return new HttpError(404, message, "not_found");
}

export function conflict(message: string, details?: unknown): HttpError {
  return new HttpError(409, message, "conflict", details);
}
