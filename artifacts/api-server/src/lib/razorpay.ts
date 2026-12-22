import crypto from "node:crypto";

export type RazorpayMode = "live" | "test" | "mock";

export function getRazorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || "";

  let mode: RazorpayMode = "mock";
  if (keyId && keySecret) {
    mode = keyId.startsWith("rzp_live_") ? "live" : "test";
  }

  return { keyId, keySecret, webhookSecret, mode };
}

export async function createRazorpayOrder(params: {
  amountInPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string; mode: RazorpayMode }> {
  const { keyId, keySecret, mode } = getRazorpayConfig();

  if (mode === "mock") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Razorpay keys are not configured in production.");
    }
    const mockId = `mock_order_${crypto.randomBytes(8).toString("hex")}`;
    return {
      id: mockId,
      amount: params.amountInPaise,
      currency: "INR",
      mode: "mock",
    };
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amountInPaise,
      currency: "INR",
      receipt: params.receipt.slice(0, 40),
      notes: params.notes || {},
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Razorpay order creation failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string; amount: number; currency: string };
  return {
    id: data.id,
    amount: data.amount,
    currency: data.currency || "INR",
    mode,
  };
}

export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const { keySecret, mode } = getRazorpayConfig();

  if (mode === "mock") {
    if (process.env.NODE_ENV === "production") return false;
    return (
      params.orderId.startsWith("mock_order_") &&
      params.paymentId.startsWith("mock_pay_") &&
      params.signature === "mock_verified"
    );
  }

  if (!keySecret || !params.orderId || !params.paymentId || !params.signature) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string | Buffer,
  signature: string | undefined,
): boolean {
  const { webhookSecret } = getRazorpayConfig();
  if (!webhookSecret || !signature) return false;
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signature, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function createRazorpayRefund(params: {
  paymentId: string;
  amountInPaise: number;
  notes?: Record<string, string>;
}): Promise<{ id: string; status: string; amount: number; mode: RazorpayMode }> {
  const { keyId, keySecret, mode } = getRazorpayConfig();

  if (mode === "mock" || params.paymentId.startsWith("mock_pay_")) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Razorpay keys are required for refunds in production.");
    }
    return {
      id: `mock_rfnd_${crypto.randomBytes(6).toString("hex")}`,
      status: "processed",
      amount: params.amountInPaise,
      mode: "mock",
    };
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const res = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: params.amountInPaise,
        speed: "normal",
        notes: params.notes || {},
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Razorpay refund failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string; status: string; amount: number };
  return {
    id: data.id,
    status: data.status || "processed",
    amount: data.amount,
    mode,
  };
}
