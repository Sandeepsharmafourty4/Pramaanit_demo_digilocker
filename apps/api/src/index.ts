import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./logging.js";

const server = createApp();

server.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
      liveApiCallsEnabled: env.DECENTRO_LIVE_CALLS_ENABLED,
      uistreamsEnabled: env.DECENTRO_UISTREAMS_ENABLED,
      runtime: "node:http",
    },
    "poc_server_started",
  );
});
