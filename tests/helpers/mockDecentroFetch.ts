import { DECENTRO_DIGILOCKER_ENDPOINTS } from "../../apps/api/src/services/digilocker/endpoints.js";
import {
  mockAccessTokenSuccess,
  mockConsentFailure,
  mockDownloadFileSuccess,
  mockInitiateSessionSuccess,
  mockIssuedFilesSuccess,
} from "../fixtures/decentro-digilocker.js";

type RouteHandler = (body: unknown) => { status: number; json: unknown };

/**
 * Builds a fetch mock that never touches the network.
 * Inspects path only — does not assert credential header values in logs.
 */
export function createMockDecentroFetch(
  overrides: Partial<Record<string, RouteHandler>> = {},
): typeof fetch {
  const routes: Record<string, RouteHandler> = {
    [DECENTRO_DIGILOCKER_ENDPOINTS.initiateSession]: (body) => {
      const consent = (body as { consent?: unknown })?.consent;
      if (consent !== true) {
        return { status: 400, json: mockConsentFailure };
      }
      return { status: 200, json: mockInitiateSessionSuccess };
    },
    [DECENTRO_DIGILOCKER_ENDPOINTS.accessTokenFromCode]: () => ({
      status: 200,
      json: mockAccessTokenSuccess,
    }),
    [DECENTRO_DIGILOCKER_ENDPOINTS.issuedFiles]: () => ({
      status: 200,
      json: mockIssuedFilesSuccess,
    }),
    [DECENTRO_DIGILOCKER_ENDPOINTS.downloadFile]: () => ({
      status: 200,
      json: mockDownloadFileSuccess,
    }),
    ...overrides,
  };

  return async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = new URL(url).pathname;
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : null;
    const handler = routes[path];
    if (!handler) {
      return new Response(JSON.stringify({ message: `unmocked path ${path}` }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    const result = handler(body);
    return new Response(JSON.stringify(result.json), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  };
}
