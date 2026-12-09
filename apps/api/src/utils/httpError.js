/** An error whose message is safe to return to the client. */
export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.expose = true;
  }
}

export function badRequest(message, code) {
  return new HttpError(400, message, code);
}

export function notFound(message = 'Not found.') {
  return new HttpError(404, message, 'NOT_FOUND');
}

export function conflict(message, code) {
  return new HttpError(409, message, code);
}
