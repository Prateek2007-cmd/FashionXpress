import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import path from "path";
import fs from "fs";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { ensureTrialSchema } from "./lib/ensure-schema.js";

const app: Express = express();

// Best-effort: add any missing columns (users.is_active, partner contact
// fields, trial/payment columns) before traffic depends on them.
void ensureTrialSchema();

app.use((req: Request, _res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV !== "production") {
    logger.info(`${req.method} ${req.url}`);
  }
  next();
});

// CORS: allow the storefront on production domains and any Vercel preview
// deployment (*.vercel.app), plus local dev. Preview origins change on every
// deployment, so a fixed allowlist would break login OTP on previews.
const corsOrigin = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
) => {
  if (!origin) return callback(null, true); // curl / same-origin / server-to-server
  try {
    const { hostname, protocol } = new URL(origin);
    const allowed =
      hostname === "thefashionxpress.com" ||
      hostname === "www.thefashionxpress.com" ||
      hostname.endsWith(".vercel.app") ||
      hostname === "localhost" ||
      hostname === "127.0.0.1";
    if (allowed && (protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1")) {
      return callback(null, true);
    }
  } catch {
    /* fall through to reject */
  }
  return callback(new Error(`CORS: origin not allowed: ${origin}`));
};
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(
  express.json({
    limit: "50mb",
    verify: (req: Request, _res: Response, buf: Buffer) => {
      if (req.originalUrl?.includes("/payments/webhook")) {
        (req as any).rawBody = Buffer.from(buf);
      }
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Serve uploaded files statically if they exist (local only)
if (!process.env.VERCEL) {
  const uploadsPath = path.join(process.cwd(), "public", "uploads");
  if (fs.existsSync(uploadsPath)) {
    app.use("/uploads", express.static(uploadsPath));
  }
}

// API Routes
app.use("/api", router);

// Root route handler for API-only deployments (e.g. Vercel)
app.get("/", (_req: Request, res: Response) => {
  res.json({
    name: "The Fashion Xpress API Server",
    status: "active",
    version: "1.0.0",
    message: "Server is running smoothly. Access endpoints under /api (e.g. /api/healthz)",
  });
});

// Fallback handler for unmatched non-API routes
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method !== "GET" || req.path.startsWith("/api") || req.path.startsWith("/uploads")) {
    next();
    return;
  }

  res.json({
    name: "The Fashion Xpress API Server",
    status: "active",
    path: req.path,
    endpoints: "/api",
  });
});

export default app;
