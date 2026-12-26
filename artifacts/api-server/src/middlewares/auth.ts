import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { getBearerToken, verifyToken, type Role } from "../lib/auth.js";
import { ensureTrialSchema } from "../lib/ensure-schema.js";

export interface AuthedRequest extends Request {
  auth?: {
    userId: number;
    role: Role;
  };
}

export function requireAuth(...roles: Role[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: "Missing authentication token" });
      return;
    }

    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    if (roles.length > 0 && !roles.includes(payload.role)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }

    // Suspended accounts (e.g. a deactivated merchant) lose access
    // immediately, even though their JWT may still be unexpired.
    if (payload.role !== "customer") {
      try {
        await ensureTrialSchema();
        const [user] = await db
          .select({ isActive: usersTable.isActive })
          .from(usersTable)
          .where(eq(usersTable.id, payload.userId));
        if (!user) {
          res.status(401).json({ error: "Account no longer exists" });
          return;
        }
        if (user.isActive === false) {
          res.status(403).json({ error: "Account suspended. Contact admin." });
          return;
        }
      } catch (err) {
        console.error("requireAuth suspension check failed:", err);
        res.status(503).json({ error: "Could not verify account status" });
        return;
      }
    }

    req.auth = { userId: payload.userId, role: payload.role };
    next();
  };
}
