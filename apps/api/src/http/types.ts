import type { IncomingMessage, ServerResponse } from "node:http";

export type HttpRequest = IncomingMessage & {
  requestId: string;
  urlPath: string;
  query: Record<string, unknown>;
  body: unknown;
};

export type HttpResponse = ServerResponse;

export type RouteHandler = (
  req: HttpRequest,
  res: HttpResponse,
) => void | Promise<void>;

export type Route = {
  method: string;
  path: string;
  handler: RouteHandler;
};
