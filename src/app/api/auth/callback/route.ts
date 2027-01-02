import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { ensureHostRecord } from "@/lib/ensure-host";
import type { Database } from "@/types/database";
import type { EmailOtpType } from "@supabase/supabase-js";

export async function GET(req: NextRequest) {
  const { searchParams, origin } = new URL(req.url);
  const code = searchParams.get("code");
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const rawNext = searchParams.get("next") ?? "/dashboard";
  // Prevent open redirect — only allow relative paths, block protocol-relative URLs
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/dashboard";

  if (code || (token_hash && type)) {
    // Build a Supabase client that writes cookies directly onto the response
    const response = NextResponse.redirect(`${origin}${next}`);

    const supabase = createServerClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    let authError: Error | null = null;

    if (code) {
      // PKCE flow — works when user clicks the link in the same browser
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      authError = error;
    }

    if ((!code || authError) && token_hash && type) {
      // Token hash fallback — works even when opened in a different browser
      const { error } = await supabase.auth.verifyOtp({ token_hash, type });
      authError = error;
    }

    if (authError) {
      console.error("Auth callback error:", authError.message);
      return NextResponse.redirect(`${origin}/login?error=auth_failed`);
    }

    // Get authenticated user
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) await ensureHostRecord(createServiceRoleClient(), user, req);

    return response;
  }

  return NextResponse.redirect(`${origin}/login?error=auth_failed`);
}
