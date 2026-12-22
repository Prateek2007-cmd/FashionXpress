import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import path from "path";
import fs from "fs";
import router from "./routes/index";
import { logger } from "./lib/logger";

const app: Express = express();

app.use((req: Request, _res: Response, next: NextFunction) => {
  if (process.env.NODE_ENV !== "production") {
    logger.info(`${req.method} ${req.url}`);
  }
  next();
});

app.use(cors({ origin: true, credentials: true }));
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
    message: "Server is running smoothly. Access endpoints under /api (e.g. /api/health)",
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
