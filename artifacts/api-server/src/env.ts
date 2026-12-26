import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Look for .env next to the api-server, at the repo root, and relative to
// the current working directory, so local restarts work from any folder.
const here = path.dirname(fileURLToPath(import.meta.url));
const envPaths = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../../.env"),
  path.resolve(here, "../.env"),
  path.resolve(here, "../../../.env"),
  path.resolve(here, "../../../../.env"),
];

for (const envPath of envPaths) {
  if (fs.existsSync(envPath)) {
    try {
      // @ts-ignore
      if (typeof process.loadEnvFile === "function") {
        // @ts-ignore
        process.loadEnvFile(envPath);
      }
      break;
    } catch {}
  }
}
