import { createServer, type Server } from "node:http";
import {
  createRequestHandler,
} from "./http/router.js";
import type { DigilockerRouteDeps } from "./http/digilockerRoutes.js";

/**
 * Creates the DigiLocker POC API server using Node.js native `node:http`.
 * No Express / Fastify / Hono.
 * Optional digilockerDeps inject mock Decentro transport for tests only.
 */
export function createApp(digilockerDeps: DigilockerRouteDeps = {}): Server {
  return createServer(createRequestHandler(digilockerDeps));
}
