import { NextRequest, NextResponse, after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { createRateLimiter } from "@/lib/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { logEvent, EventType } from "@/lib/history-log";
import { loginCodeEmail } from "@/lib/host-emails";

// Lazy singleton — created once per cold start, not per request
let resendClient: Resend | null = null;
function getResendClient(apiKey: string): Resend {
  if (!resendClient) resendClient = new Resend(apiKey);
  return resendClient;
}

const otpRateLimit = createRateLimiter({ limit: 5, windowMs: 60_000, name: "send-otp" });

/**
 * Supabase's sign-in errors as two codes (F-19). "Email not confirmed" comes
 * only with the right password, so naming it tells nobody anything new; every
 * other refusal reads the same, so the answer cannot reveal which emails exist.
 */
function signInRefusal(message: string | undefined) {
  const error = /not confirmed/i.test(message ?? "") ? "EMAIL_NOT_CONFIRMED" : "INVALID_CREDENTIALS";
  return NextResponse.json({ error }, { status: 401 });
}

export async function POST(req: NextRequest) {
  const rateLimited = await otpRateLimit.check(req);
  if (rateLimited) return rateLimited;

  try {
    const { email, password, turnstileToken, source } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    // Run Turnstile verification and credential check in parallel
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );

    const [captchaResult, signInResult] = await Promise.all([
      verifyTurnstileToken(turnstileToken || ""),
      supabase.auth.signInWithPassword({ email, password }),
    ]);

    if (captchaResult === "fail") {
      return NextResponse.json(
        { error: "CAPTCHA verification failed" },
        { status: 403 }
      );
    }

    if (signInResult.error) {
      return signInRefusal(signInResult.error.message);
    }

    // Sign out the throwaway client (fire-and-forget — no need to await).
    // Local scope: the default (global) revokes every session the user has,
    // signing them out on their other devices at each login.
    supabase.auth.signOut({ scope: "local" }).catch(() => {});

    // Check if host has OTP disabled (admin logins always require OTP).
    // By the login's user id: hosts.email is editable and may name a staff
    // login, which must never inherit the owner's OTP opt-out.
    const serviceClient = createServiceRoleClient();
    if (source !== "admin") {
      const { data: hostRecord } = await serviceClient
        .from("hosts")
        .select("require_otp")
        .eq("user_id", signInResult.data.user.id)
        .single() as { data: { require_otp: boolean } | null };

      if (hostRecord && hostRecord.require_otp === false) {
        // OTP not required — complete login directly
        const serverSupabase = await createServerSupabaseClient();
        const { error: directSignInError } = await serverSupabase.auth.signInWithPassword({
          email,
          password,
        });

        if (directSignInError) {
          return signInRefusal(directSignInError.message);
        }

        after(async () => {
          await logEvent({
            entityType: "host",
            entityId: email,
            eventType: EventType.HOST_LOGIN,
            actorType: "host",
            actorId: null,
            data: { email, otpSkipped: true },
            req,
          });
        });

        return NextResponse.json({ success: true, otpRequired: false });
      }
    }

    // Generate 6-digit OTP code
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5 minutes

    // Store OTP in DB (delete old codes first, then insert new one)
    await serviceClient.from("login_otps").delete().eq("email", email);
    const { error: insertError } = await serviceClient
      .from("login_otps")
      .insert({ email, code, expires_at: expiresAt } as never);

    if (insertError) {
      console.error("[OTP] Failed to store OTP:", insertError);
      return NextResponse.json(
        { error: "Failed to generate verification code" },
        { status: 500 }
      );
    }

    // Send OTP email via Resend
    const apiKey = (process.env.RESEND_API_KEY || "").replace(/["']/g, "").trim();
    if (apiKey && apiKey !== "your_resend_api_key") {
      try {
        const resend = getResendClient(apiKey);
        const DEFAULT_FROM = "Peaksnature <onboarding@resend.dev>";
        const cleaned = (process.env.RESEND_FROM_EMAIL || "").replace(/["'\r\n]/g, "").trim();
        const fromEmail = cleaned
          ? cleaned.replace(/<([^>]+)>/, (_, email: string) => `<${email.replace(/\s+/g, "")}>`)
          : DEFAULT_FROM;

        // Same rule as the magic link: Thai unless the visitor chose English.
        // The admin area is English-only, so its code email is too. (`source`
        // comes from the client; here it only picks the language.)
        const lang = source === "admin" || req.cookies.get("locale")?.value === "en" ? "en" : "th";
        const { data, error: sendError } = await resend.emails.send({
          from: fromEmail,
          to: email,
          subject: lang === "en" ? "Your Peaksnature Login Code" : "รหัสเข้าสู่ระบบ Peaksnature",
          html: loginCodeEmail(code, lang),
        });

        if (sendError) {
          console.error("[OTP] Resend API error:", JSON.stringify(sendError));
          return NextResponse.json(
            { error: "Failed to send verification email" },
            { status: 500 }
          );
        }
      } catch (emailError) {
        return NextResponse.json(
          { error: "Failed to send verification email" },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({ success: true, otpRequired: true });
  } catch (error) {
    console.error("[OTP] send-otp error:", error);
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
