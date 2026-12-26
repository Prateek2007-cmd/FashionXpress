import { Router, type IRouter, type Request, type Response } from "express";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db, usersTable, customersTable, otpCodesTable, cartItemsTable, productsTable } from "@workspace/db";
import {
  RegisterCustomerBody,
  RegisterCustomerResponse,
  LoginBody,
  LoginResponse,
  GetCurrentUserResponse,
} from "@workspace/api-zod";
import { comparePassword, hashPassword, signToken } from "../lib/auth.js";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import {
  generateOtpCode,
  hashOtp,
  normalizeIndianPhone,
  sendWhatsAppOtp,
} from "../lib/whatsapp.js";
import { isValidEmail, normalizeEmail, sendEmailOtp } from "../lib/email.js";
import { ensureAuthSchema } from "../lib/ensure-schema.js";

const router: IRouter = Router();

async function mergeGuestCart(userId: number, guestCart: any) {
  if (!Array.isArray(guestCart) || guestCart.length === 0) return;
  try {
    let [customer] = await db
      .select()
      .from(customersTable)
      .where(eq(customersTable.userId, userId));
    if (!customer) {
      [customer] = await db.insert(customersTable).values({ userId }).returning();
    }
    if (!customer) return;

    for (const rawItem of guestCart) {
      const productId = Number(rawItem?.productId || rawItem?.product?.id || rawItem?.id);
      const size = String(rawItem?.size || "M").trim();
      const quantity = Math.max(1, Number(rawItem?.quantity || 1));
      if (!productId || Number.isNaN(productId)) continue;

      const [product] = await db
        .select({ id: productsTable.id })
        .from(productsTable)
        .where(eq(productsTable.id, productId));
      if (!product) continue;

      const [existing] = await db
        .select()
        .from(cartItemsTable)
        .where(
          and(
            eq(cartItemsTable.customerId, customer.id),
            eq(cartItemsTable.productId, productId),
            eq(cartItemsTable.size, size),
          ),
        );
      if (existing) {
        await db
          .update(cartItemsTable)
          .set({ quantity: Math.max(existing.quantity, quantity) })
          .where(eq(cartItemsTable.id, existing.id));
      } else {
        await db.insert(cartItemsTable).values({
          customerId: customer.id,
          productId,
          size,
          quantity,
        });
      }
    }
  } catch (err) {
    console.warn("[Auth] Failed to merge guest cart:", err);
  }
}

async function verifyStoredOtp(
  phone10: string,
  otp: string,
  purpose: "login" | "reset_password",
  channel: "whatsapp" | "email" = "whatsapp",
): Promise<{ ok: boolean; error?: string; rowId?: number }> {
  await ensureAuthSchema();
  const now = new Date();
  const [latest] = await db
    .select()
    .from(otpCodesTable)
    .where(
      and(
        eq(otpCodesTable.phone, phone10),
        eq(otpCodesTable.purpose, purpose),
        isNull(otpCodesTable.verifiedAt),
        gt(otpCodesTable.expiresAt, now),
      ),
    )
    .orderBy(desc(otpCodesTable.createdAt))
    .limit(1);

  if (!latest) {
    return { ok: false, error: "OTP expired or not found. Please request a new OTP." };
  }
  if (latest.attempts >= 5) {
    return { ok: false, error: "Too many invalid attempts. Please request a new OTP." };
  }

  if (hashOtp(otp.trim()) !== latest.codeHash) {
    await db
      .update(otpCodesTable)
      .set({ attempts: latest.attempts + 1 })
      .where(eq(otpCodesTable.id, latest.id));
    return {
      ok: false,
      error:
        channel === "email"
          ? "Invalid OTP. Please check your email and try again."
          : "Invalid OTP. Please check your WhatsApp message and try again.",
    };
  }

  await db
    .update(otpCodesTable)
    .set({ verifiedAt: new Date() })
    .where(eq(otpCodesTable.id, latest.id));

  return { ok: true, rowId: latest.id };
}

// ── WhatsApp OTP: Send OTP (Customers + Employees) ─────────────────────────
router.post("/auth/otp/send", async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureAuthSchema();
    const rawPhone = String(req.body?.phone || "").trim();
    const purpose: "login" | "reset_password" =
      req.body?.purpose === "reset_password" ? "reset_password" : "login";
    const phone10 = normalizeIndianPhone(rawPhone);

    if (!/^[6-9]\d{9}$/.test(phone10)) {
      res.status(400).json({ error: "Please enter a valid 10-digit Indian mobile number." });
      return;
    }

    // For password reset, ensure the account exists
    if (purpose === "reset_password") {
      const existing = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(sql`regexp_replace(${usersTable.phone}, '[^0-9]', '', 'g') LIKE ${"%" + phone10}`)
        .limit(1);
      if (existing.length === 0) {
        res.status(404).json({ error: "No account found with this mobile number." });
        return;
      }
    }

    // Basic resend cooldown (30s)
    const [recent] = await db
      .select()
      .from(otpCodesTable)
      .where(
        and(
          eq(otpCodesTable.phone, phone10),
          eq(otpCodesTable.purpose, purpose),
        ),
      )
      .orderBy(desc(otpCodesTable.createdAt))
      .limit(1);

    if (recent && Date.now() - new Date(recent.createdAt).getTime() < 30_000) {
      res.status(429).json({
        error: "Please wait 30 seconds before requesting another OTP.",
      });
      return;
    }

    const otp = generateOtpCode(6);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await db.insert(otpCodesTable).values({
      phone: phone10,
      codeHash: hashOtp(otp),
      purpose,
      expiresAt,
    });

    const result = await sendWhatsAppOtp(phone10, otp, purpose);
    if (!result.sent) {
      res.status(502).json({
        error: result.error || "Could not send WhatsApp OTP. Please try again.",
      });
      return;
    }

    res.json({
      success: true,
      channel: "whatsapp",
      provider: result.provider,
      phone: phone10,
      expiresInSeconds: 300,
      message:
        result.provider === "dev_mock"
          ? "Local test mode: OTP generated (configure WhatsApp Cloud API for live delivery)."
          : `OTP sent to WhatsApp +91 ${phone10}`,
      ...(result.devOtp ? { devOtp: result.devOtp } : {}),
    });
  } catch (err: any) {
    console.error("POST /auth/otp/send error:", err);
    res.status(500).json({ error: "Failed to send OTP." });
  }
});

// ── WhatsApp OTP: Verify OTP & Sign In (or Auto-Register Customer) ─────────
router.post("/auth/otp/verify", async (req: Request, res: Response): Promise<void> => {
  try {
    const phone10 = normalizeIndianPhone(String(req.body?.phone || ""));
    const otp = String(req.body?.otp || "").trim();
    const providedName = String(req.body?.name || "").trim();
    const guestCart = req.body?.guestCart;

    if (!/^[6-9]\d{9}$/.test(phone10)) {
      res.status(400).json({ error: "Invalid mobile number." });
      return;
    }
    if (!/^\d{4,6}$/.test(otp)) {
      res.status(400).json({ error: "Please enter the 6-digit OTP sent to your WhatsApp." });
      return;
    }

    const check = await verifyStoredOtp(phone10, otp, "login");
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }

    // Find matching user (prefer real account over guest account)
    const candidates = await db
      .select()
      .from(usersTable)
      .where(sql`regexp_replace(${usersTable.phone}, '[^0-9]', '', 'g') LIKE ${"%" + phone10}`);

    candidates.sort((a, b) => {
      const aIsGuest = a.email.includes("@guest.fashion-xpress.com");
      const bIsGuest = b.email.includes("@guest.fashion-xpress.com");
      if (aIsGuest && !bIsGuest) return 1;
      if (!aIsGuest && bIsGuest) return -1;
      return b.id - a.id;
    });

    let user = candidates[0];
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      const randomPasswordHash = await hashPassword(generateOtpCode(6) + Date.now());
      const [inserted] = await db
        .insert(usersTable)
        .values({
          name: providedName || `Customer ${phone10.slice(-4)}`,
          email: `wa-${phone10}@whatsapp.fashion-xpress.com`,
          phone: phone10,
          passwordHash: randomPasswordHash,
          role: "customer",
        })
        .returning();
      user = inserted!;
      await db.insert(customersTable).values({ userId: user.id }).onConflictDoNothing();
    } else if (user.email.includes("@guest.fashion-xpress.com") && providedName) {
      const [updated] = await db
        .update(usersTable)
        .set({ name: providedName, phone: phone10 })
        .where(eq(usersTable.id, user.id))
        .returning();
      user = updated!;
    } else if (isNewUser === false && providedName && user.name.startsWith("Customer ")) {
      const [updated] = await db
        .update(usersTable)
        .set({ name: providedName })
        .where(eq(usersTable.id, user.id))
        .returning();
      user = updated!;
    }

    if ((user as any).isActive === false) {
      res.status(403).json({ error: "Account suspended. Contact admin." });
      return;
    }
    await mergeGuestCart(user.id, guestCart);

    const token = signToken({
      userId: user.id,
      role: user.role as "customer" | "admin" | "executive" | "merchant",
    });

    res.json({
      token,
      isNewUser,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role,
        pincode: (user as any).pincode ?? null,
        address: (user as any).address ?? null,
        createdAt: user.createdAt,
      },
    });
  } catch (err: any) {
    console.error("POST /auth/otp/verify error:", err);
    res.status(500).json({ error: "OTP verification failed." });
  }
});


// ── Email OTP: Send OTP (primary login until WhatsApp is configured) ───────
// OTP rows reuse otp_codes; the phone column stores `email:<address>` so no
// migration is needed and WhatsApp rows never collide with email rows.
router.post("/auth/email-otp/send", async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureAuthSchema();
    const email = normalizeEmail(String(req.body?.email || ""));
    const purpose: "login" | "reset_password" =
      req.body?.purpose === "reset_password" ? "reset_password" : "login";
    if (!isValidEmail(email)) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (purpose === "reset_password") {
      const existing = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, email))
        .limit(1);
      if (existing.length === 0) {
        res.status(404).json({ error: "No account found with this email address." });
        return;
      }
    }
    const identifier = `email:${email}`;
    const [recent] = await db
      .select()
      .from(otpCodesTable)
      .where(and(eq(otpCodesTable.phone, identifier), eq(otpCodesTable.purpose, purpose)))
      .orderBy(desc(otpCodesTable.createdAt))
      .limit(1);
    if (recent && Date.now() - new Date(recent.createdAt).getTime() < 30_000) {
      res.status(429).json({ error: "Please wait 30 seconds before requesting another OTP." });
      return;
    }
    const otp = generateOtpCode(6);
    await db.insert(otpCodesTable).values({
      phone: identifier,
      codeHash: hashOtp(otp),
      purpose,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });
    const result = await sendEmailOtp(email, otp, purpose);
    if (!result.sent) {
      res.status(502).json({
        error: result.error || "Could not send email OTP. Please try again.",
      });
      return;
    }
    res.json({
      success: true,
      channel: "email",
      provider: result.provider,
      email,
      expiresInSeconds: 300,
      message:
        result.provider === "dev_mock"
          ? "Local test mode: OTP generated (configure email provider for live delivery)."
          : `OTP sent to ${email}`,
      ...(result.devOtp ? { devOtp: result.devOtp } : {}),
    });
  } catch (err: any) {
    console.error("POST /auth/email-otp/send error:", err);
    res.status(500).json({ error: "Failed to send OTP." });
  }
});

// ── Email OTP: Verify OTP & Sign In (or Auto-Register Customer) ────────────
router.post("/auth/email-otp/verify", async (req: Request, res: Response): Promise<void> => {
  try {
    const email = normalizeEmail(String(req.body?.email || ""));
    const otp = String(req.body?.otp || "").trim();
    const providedName = String(req.body?.name || "").trim();
    const guestCart = req.body?.guestCart;
    if (!isValidEmail(email)) {
      res.status(400).json({ error: "Invalid email address." });
      return;
    }
    if (!/^\d{4,6}$/.test(otp)) {
      res.status(400).json({ error: "Please enter the 6-digit OTP sent to your email." });
      return;
    }
    const check = await verifyStoredOtp(`email:${email}`, otp, "login", "email");
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }
    let [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, email))
      .limit(1);
    let isNewUser = false;
    if (!user) {
      isNewUser = true;
      const randomPasswordHash = await hashPassword(generateOtpCode(6) + Date.now());
      const [inserted] = await db
        .insert(usersTable)
        .values({
          name: providedName || email.split("@")[0],
          email,
          phone: null,
          passwordHash: randomPasswordHash,
          role: "customer",
        })
        .returning();
      user = inserted!;
      await db.insert(customersTable).values({ userId: user.id }).onConflictDoNothing();
    } else if (providedName && (user.name.startsWith("Customer ") || !user.name)) {
      const [updated] = await db
        .update(usersTable)
        .set({ name: providedName })
        .where(eq(usersTable.id, user.id))
        .returning();
      user = updated!;
    }
    if ((user as any).isActive === false) {
      res.status(403).json({ error: "Account suspended. Contact admin." });
      return;
    }
    await mergeGuestCart(user.id, guestCart);
    const token = signToken({
      userId: user.id,
      role: user.role as "customer" | "admin" | "executive" | "merchant",
    });
    res.json({
      token,
      isNewUser,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role: user.role,
        pincode: (user as any).pincode ?? null,
        address: (user as any).address ?? null,
        createdAt: user.createdAt,
      },
    });
  } catch (err: any) {
    console.error("POST /auth/email-otp/verify error:", err);
    res.status(500).json({ error: "OTP verification failed." });
  }
});

router.post("/auth/register", async (req: Request, res: Response): Promise<void> => {
  const parsed = RegisterCustomerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { name, email, password, phone } = parsed.data;
  const pincode = (req.body as any).pincode;
  const address = (req.body as any).address;

  const normalizedEmail = email.trim().toLowerCase();
  const cleanPhoneDigits = phone ? phone.replace(/\D/g, "") : "";

  // Check existing by email
  const [existingEmailUser] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, normalizedEmail));

  if (existingEmailUser && !existingEmailUser.email.includes("@guest.fashion-xpress.com")) {
    res.status(400).json({ error: "An account with this email already exists" });
    return;
  }

  // Check existing by phone
  let existingPhoneUser = null;
  if (cleanPhoneDigits.length >= 10) {
    const [found] = await db
      .select()
      .from(usersTable)
      .where(sql`regexp_replace(${usersTable.phone}, '[^0-9]', '', 'g') LIKE ${'%' + cleanPhoneDigits.slice(-10)}`);
    if (found && !found.email.includes("@guest.fashion-xpress.com") && found.id !== existingEmailUser?.id) {
      res.status(400).json({ error: "An account with this phone number already exists" });
      return;
    }
    existingPhoneUser = found;
  }

  const passwordHash = await hashPassword(password);
  const targetGuestUser = (existingEmailUser?.email.includes("@guest.fashion-xpress.com") ? existingEmailUser : null) ||
    (existingPhoneUser?.email.includes("@guest.fashion-xpress.com") ? existingPhoneUser : null);

  let user;
  if (targetGuestUser) {
    // Upgrade existing guest user to registered account
    const [updated] = await db
      .update(usersTable)
      .set({
        name,
        email: normalizedEmail,
        phone: phone ? phone.trim() : targetGuestUser.phone,
        passwordHash,
        role: "customer",
      })
      .where(eq(usersTable.id, targetGuestUser.id))
      .returning();
    user = updated;
  } else {
    // Insert new user
    const [inserted] = await db
      .insert(usersTable)
      .values({
        name,
        email: normalizedEmail,
        phone: phone ? phone.trim() : null,
        passwordHash,
        role: "customer",
        pincode: pincode?.trim() || null,
        address: address?.trim() || null,
      })
      .returning();
    user = inserted;

    if (user) {
      const [existingCust] = await db.select().from(customersTable).where(eq(customersTable.userId, user.id));
      if (!existingCust) {
        await db.insert(customersTable).values({ userId: user.id });
      }
    }
  }

  if (!user) {
    res.status(500).json({ error: "Failed to create account" });
    return;
  }

  const token = signToken({ userId: user.id, role: "customer" });
  res.status(201).json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      pincode: (user as any).pincode ?? null,
      address: (user as any).address ?? null,
      createdAt: user.createdAt,
    },
  });
});

router.post("/auth/login", async (req: Request, res: Response): Promise<void> => {
  await ensureAuthSchema().catch(() => {});
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = parsed.data.email.trim().toLowerCase();
  const rawInput = parsed.data.email.trim();
  const digits = rawInput.replace(/\D/g, "");
  const password = parsed.data.password.trim();

  // Search by either email OR mobile phone number (flexible digit matching)
  const conditions = [
    eq(usersTable.email, input),
    eq(usersTable.phone, rawInput)
  ];

  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    conditions.push(
      sql`regexp_replace(${usersTable.phone}, '[^0-9]', '', 'g') LIKE ${'%' + last10}`
    );
  }

  const candidates = await db
    .select()
    .from(usersTable)
    .where(or(...conditions));

  if (!candidates.length) {
    res.status(401).json({ error: "Invalid email/phone or password" });
    return;
  }

  // Sort candidate users so real registered accounts come before guest accounts
  candidates.sort((a, b) => {
    const aIsGuest = a.email.includes("@guest.fashion-xpress.com");
    const bIsGuest = b.email.includes("@guest.fashion-xpress.com");
    if (aIsGuest && !bIsGuest) return 1;
    if (!aIsGuest && bIsGuest) return -1;
    return b.id - a.id;
  });

  let user = null;
  for (const candidate of candidates) {
    if (await comparePassword(password, candidate.passwordHash)) {
      user = candidate;
      break;
    }
  }

  if (!user) {
    res.status(401).json({ error: "Invalid email/phone or password" });
    return;
  }
  if ((user as any).isActive === false) {
    res.status(403).json({ error: "Account suspended. Contact admin." });
    return;
  }

  const token = signToken({ userId: user.id, role: user.role as "customer" | "admin" | "executive" | "merchant" });
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      pincode: (user as any).pincode ?? null,
      address: (user as any).address ?? null,
      createdAt: user.createdAt,
    },
  });
});

router.post("/auth/reset-password", async (req: Request, res: Response): Promise<void> => {
  const { emailOrPhone, otp, newPassword } = req.body || {};
  if (!emailOrPhone || !otp || !newPassword) {
    res.status(400).json({ error: "Mobile number, WhatsApp OTP, and new password are required." });
    return;
  }
  if (String(newPassword).trim().length < 6) {
    res.status(400).json({ error: "New password must be at least 6 characters." });
    return;
  }
  const phone10 = normalizeIndianPhone(String(emailOrPhone));
  if (!/^[6-9]\d{9}$/.test(phone10)) {
    res.status(400).json({ error: "Please enter the registered 10-digit mobile number." });
    return;
  }

  const otpCheck = await verifyStoredOtp(phone10, String(otp), "reset_password");
  if (!otpCheck.ok) {
    res.status(401).json({ error: otpCheck.error });
    return;
  }

  const candidates = await db
    .select()
    .from(usersTable)
    .where(sql`regexp_replace(${usersTable.phone}, '[^0-9]', '', 'g') LIKE ${"%" + phone10}`);

  if (!candidates.length) {
    res.status(404).json({ error: "No account found with this mobile number." });
    return;
  }

  candidates.sort((a, b) => {
    const aIsGuest = a.email.includes("@guest.fashion-xpress.com");
    const bIsGuest = b.email.includes("@guest.fashion-xpress.com");
    if (aIsGuest && !bIsGuest) return 1;
    if (!aIsGuest && bIsGuest) return -1;
    return b.id - a.id;
  });

  const user = candidates[0]!;
  const passwordHash = await hashPassword(String(newPassword).trim());

  await db
    .update(usersTable)
    .set({ passwordHash })
    .where(eq(usersTable.id, user.id));

  const token = signToken({ userId: user.id, role: user.role as "customer" | "admin" | "executive" | "merchant" });
  res.json({
    message: "Password reset successful",
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      pincode: (user as any).pincode ?? null,
      address: (user as any).address ?? null,
      createdAt: user.createdAt,
    },
  });
});

router.get(
  "/auth/me",
  requireAuth(),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.auth!.userId));

    if (!user) {
      res.status(401).json({ error: "User not found" });
      return;
    }

    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      pincode: (user as any).pincode ?? null,
      address: (user as any).address ?? null,
      createdAt: user.createdAt,
    });
  },
);

// ── Update profile (name, phone, pincode, address) ───────────────────────────
router.put(
  "/auth/profile",
  requireAuth(),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const userId = req.auth!.userId;
      const { name, phone, pincode, address } = req.body;
      const update: any = {};
      if (name) update.name = name.trim();
      if (phone !== undefined) update.phone = phone ? phone.trim() : null;
      if (pincode !== undefined) update.pincode = pincode ? pincode.trim() : null;
      if (address !== undefined) update.address = address ? address.trim() : null;

      const [updated] = await db
        .update(usersTable)
        .set(update)
        .where(eq(usersTable.id, userId))
        .returning();

      res.json({
        id: updated.id,
        email: updated.email,
        name: updated.name,
        phone: updated.phone,
        role: updated.role,
        pincode: (updated as any).pincode ?? null,
        address: (updated as any).address ?? null,
        createdAt: updated.createdAt,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

export default router;
