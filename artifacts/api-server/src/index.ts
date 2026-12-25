import "./env";
import app from "./app.js";
import { logger } from "./lib/logger.js";

// Local dev defaults to 5001 (frontend VITE_API_URL); deployed
// environments (Vercel) set PORT explicitly.
const rawPort = process.env["PORT"] || "5001";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, () => {
  logger.info({ port }, "Server listening");
}).on("error", (err) => {
  logger.error({ err }, "Error listening on port");
  process.exit(1);
});
