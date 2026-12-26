import { Router, type IRouter, type Request, type Response } from "express";
import { eq, desc } from "drizzle-orm";
import { db, partnerRequestsTable } from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { ensureTrialSchema } from "../lib/ensure-schema.js";
import { createMerchantAccount } from "./merchants.js";

const router: IRouter = Router();

router.post("/partners", async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureTrialSchema();
    const { shopName, productsSold, ownerName, phone, email, address, pincode } = req.body || {};
    const clean = (v: unknown) => String(v || "").trim();
    if (!clean(shopName) || !clean(productsSold) || !clean(ownerName) || !clean(phone) || !clean(email) || !clean(pincode)) {
      res.status(400).json({ error: "Shop name, owner name, phone, email, pincode and products sold are required" });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(email))) {
      res.status(400).json({ error: "Enter a valid email address" });
      return;
    }
    if (clean(phone).replace(/\D/g, "").length < 10) {
      res.status(400).json({ error: "Enter a valid mobile number" });
      return;
    }
    const [request] = await db.insert(partnerRequestsTable).values({
      shopName: clean(shopName), productsSold: clean(productsSold),
      ownerName: clean(ownerName), phone: clean(phone),
      email: clean(email).toLowerCase(), address: clean(address) || null,
      pincode: clean(pincode),
    }).returning();
    res.status(201).json(request);
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to submit partner request" });
  }
});

router.get("/partners", requireAuth("admin"), async (_req: AuthedRequest, res: Response): Promise<void> => {
  await ensureTrialSchema();
  const requests = await db.select().from(partnerRequestsTable).orderBy(desc(partnerRequestsTable.createdAt));
  res.json(requests);
});

router.patch("/partners/:id", requireAuth("admin"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const { status } = req.body || {};
  if (!status) { res.status(400).json({ error: "status is required" }); return; }
  const [request] = await db.update(partnerRequestsTable)
    .set({ status, updatedAt: new Date() })
    .where(eq(partnerRequestsTable.id, Number(req.params.id))).returning();
  if (!request) { res.status(404).json({ error: "Request not found" }); return; }
  res.json(request);
});

// Approve AND create the merchant login in one step. Admin sets the initial
// password in the UI and shares it with the merchant personally; it is
// never logged or returned.
router.post("/partners/:id/approve", requireAuth("admin"), async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    await ensureTrialSchema();
    const { password, commissionRate } = req.body || {};
    const [request] = await db.select().from(partnerRequestsTable)
      .where(eq(partnerRequestsTable.id, Number(req.params.id)));
    if (!request) { res.status(404).json({ error: "Request not found" }); return; }
    if (!request.email || !request.phone) {
      res.status(400).json({ error: "This old request has no email/phone. Add the merchant manually from Merchants page." });
      return;
    }
    const result = await createMerchantAccount({
      name: request.shopName, email: request.email, phone: request.phone,
      password, commissionRate, pincode: request.pincode, address: request.address,
    });
    if (!result.ok) { res.status(result.status).json({ error: result.error }); return; }
    await db.update(partnerRequestsTable)
      .set({ status: "approved", updatedAt: new Date() })
      .where(eq(partnerRequestsTable.id, request.id));
    res.status(201).json({
      merchant: { id: result.user.id, name: result.user.name, email: result.user.email, phone: result.user.phone },
      commissionRate: result.commissionRate,
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to approve partner" });
  }
});

export default router;
