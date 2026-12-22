import crypto from "node:crypto";

export interface SendWhatsAppOtpResult {
  sent: boolean;
  provider: "meta_whatsapp" | "twilio_whatsapp" | "dev_mock";
  devOtp?: string;
  error?: string;
}

export function normalizeIndianPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function hashOtp(otp: string): string {
  const secret = process.env.SESSION_SECRET || "fx-otp-local-salt";
  return crypto.createHash("sha256").update(`${secret}:${otp}`).digest("hex");
}

export function generateOtpCode(length = 6): string {
  const min = Math.pow(10, length - 1);
  const max = Math.pow(10, length);
  return crypto.randomInt(min, max).toString();
}

export async function sendWhatsAppOtp(
  rawPhone: string,
  otp: string,
  purpose: "login" | "reset_password" | "try_buy_delivery" = "login",
): Promise<SendWhatsAppOtpResult> {
  const phone10 = normalizeIndianPhone(rawPhone);
  const e164 = `91${phone10}`;
  const isProd = process.env.NODE_ENV === "production";

  const purposeText =
    purpose === "reset_password"
      ? "password reset"
      : purpose === "try_buy_delivery"
        ? "Try & Buy delivery confirmation"
        : "login";

  // 1. Meta WhatsApp Business Cloud API
  const waPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const waAccessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const waTemplateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME;

  if (waPhoneNumberId && waAccessToken) {
    try {
      const payload = waTemplateName
        ? {
            messaging_product: "whatsapp",
            to: e164,
            type: "template",
            template: {
              name: waTemplateName,
              language: { code: process.env.WHATSAPP_OTP_TEMPLATE_LANG || "en_US" },
              components: [
                {
                  type: "body",
                  parameters: [{ type: "text", text: otp }],
                },
                {
                  type: "button",
                  sub_type: "url",
                  index: "0",
                  parameters: [{ type: "text", text: otp }],
                },
              ],
            },
          }
        : {
            messaging_product: "whatsapp",
            to: e164,
            type: "text",
            text: {
              body: `Your The Fashion Xpress ${purposeText} OTP is *${otp}*. It expires in 5 minutes. Do not share this code with anyone.`,
            },
          };

      const res = await fetch(
        `https://graph.facebook.com/v20.0/${waPhoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${waAccessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );

      if (!res.ok) {
        const text = await res.text();
        console.error("[WhatsApp OTP] Meta API error:", res.status, text);
        return {
          sent: false,
          provider: "meta_whatsapp",
          error: `WhatsApp provider rejected message (${res.status})`,
        };
      }

      return { sent: true, provider: "meta_whatsapp" };
    } catch (err: any) {
      console.error("[WhatsApp OTP] Meta API request failed:", err?.message || err);
      return {
        sent: false,
        provider: "meta_whatsapp",
        error: err?.message || "Failed to reach WhatsApp API",
      };
    }
  }

  // 2. Twilio WhatsApp API fallback
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM;

  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const params = new URLSearchParams({
        From: twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`,
        To: `whatsapp:+${e164}`,
        Body: `Your The Fashion Xpress ${purposeText} OTP is ${otp}. Valid for 5 minutes.`,
      });
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${authHeader}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        },
      );

      if (!res.ok) {
        const text = await res.text();
        console.error("[WhatsApp OTP] Twilio error:", res.status, text);
        return {
          sent: false,
          provider: "twilio_whatsapp",
          error: `Twilio rejected message (${res.status})`,
        };
      }

      return { sent: true, provider: "twilio_whatsapp" };
    } catch (err: any) {
      console.error("[WhatsApp OTP] Twilio request failed:", err?.message || err);
      return {
        sent: false,
        provider: "twilio_whatsapp",
        error: err?.message || "Failed to reach Twilio API",
      };
    }
  }

  // 3. Local dev mock mode (never exposes OTP in production)
  console.log(`\n======================================================`);
  console.log(`[WHATSAPP OTP — LOCAL DEV MODE]`);
  console.log(`To: +${e164}`);
  console.log(`Purpose: ${purposeText}`);
  console.log(`OTP: ${otp}`);
  console.log(`(Configure WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN for live WhatsApp delivery)`);
  console.log(`======================================================\n`);

  if (isProd) {
    return {
      sent: false,
      provider: "dev_mock",
      error: "WhatsApp OTP provider is not configured on the server.",
    };
  }

  return { sent: true, provider: "dev_mock", devOtp: otp };
}
