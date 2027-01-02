import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { createRateLimiter } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/seo";
import { loginLinkEmail } from "@/lib/host-emails";

const magicLinkRateLimit = createRateLimiter({ limit: 5, windowMs: 60_000, name: "send-magic-link" });

export async function POST(req: NextRequest) {
  const rateLimited = await magicLinkRateLimit.check(req);
  if (rateLimited) return rateLimited;

  try {
    const { email } = await req.json();

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        { error: "Email is required" },
        { status: 400 }
      );
    }

    const trimmedEmail = email.trim().toLowerCase();
    const serviceClient = createServiceRoleClient();

    // Generate magic link (only works if user exists in Supabase).
    // Never from the request's Origin or Host: the link carries a live token,
    // and this route builds it itself, so Supabase's redirect allowlist never
    // sees it. A forged Origin would send the victim's token to another site.
    const origin = SITE_URL;

    const { data: linkData, error: linkError } =
      await serviceClient.auth.admin.generateLink({
        type: "magiclink",
        email: trimmedEmail,
        options: {
          redirectTo: `${origin}/api/auth/callback?next=/dashboard`,
        },
      });

    // No account (or any other failure): the same answer as a sent link, so
    // this route cannot be used to learn which emails have an account (F-19).
    if (linkError || !linkData) {
      console.error("[Magic Link] Generate error:", linkError?.message);
      return NextResponse.json({ success: true });
    }

    const hashedToken = linkData.properties.hashed_token;
    const magicLink = `${origin}/api/auth/callback?token_hash=${hashedToken}&type=magiclink&next=/dashboard`;

    // Send email via Resend
    const apiKey = (process.env.RESEND_API_KEY || "")
      .replace(/["']/g, "")
      .trim();

    if (!apiKey || apiKey === "your_resend_api_key") {
      return NextResponse.json({ success: true });
    }

    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);
    const DEFAULT_FROM = "Peaksnature <onboarding@resend.dev>";
    const cleaned = (process.env.RESEND_FROM_EMAIL || "")
      .replace(/["'\r\n]/g, "")
      .trim();
    const fromEmail = cleaned
      ? cleaned.replace(
          /<([^>]+)>/,
          (_, em: string) => `<${em.replace(/\s+/g, "")}>`
        )
      : DEFAULT_FROM;

    const locale = req.cookies.get("locale")?.value === "en" ? "en" : "th";
    const { error: emailError } = await resend.emails.send({
      from: fromEmail,
      to: trimmedEmail,
      subject: locale === "en" ? "Your Peaksnature Login Link" : "ลิงก์เข้าสู่ระบบ Peaksnature",
      html: loginLinkEmail(magicLink, locale),
    });

    if (emailError) {
      console.error("[Magic Link] Resend error:", JSON.stringify(emailError));
      return NextResponse.json(
        { error: "Failed to send login link" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Magic Link] Error:", error);
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
