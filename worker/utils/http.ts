export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = { "cache-control": "no-store" }) {
  return Response.json(data, { status, headers });
}
