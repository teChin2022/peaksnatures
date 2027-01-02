"use client";

import { useState, useCallback, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Eye, EyeOff, Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import OtpModal from "@/components/otp-modal";
import { isValidEmail } from "@/lib/utils";
import { hostNextPath } from "@/lib/next-path";

/**
 * Copy for the codes /api/auth/send-otp and /verify-otp answer with. They no
 * longer pass Supabase's own (English) message through (audit F-19).
 */
function authErrorKey(code: unknown) {
  if (code === "INVALID_CREDENTIALS") return "errorInvalidCredentials";
  if (code === "EMAIL_NOT_CONFIRMED") return "errorEmailNotConfirmed";
  return "errorGeneric";
}

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations("auth");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // /api/auth/callback sends every link it cannot use here.
  const [error, setError] = useState<string | null>(searchParams.get("error") === "auth_failed" ? t("errorLinkFailed") : null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const turnstileRef = useRef<TurnstileInstance>(null);
  // Set by a right password on an unconfirmed email: who a new link may go to.
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUnconfirmedEmail(null);
    setLinkSentTo(null);
    setTouched(new Set(["email", "password"]));

    if (!isValidEmail(email)) {
      setError(t("errorInvalidEmail"));
      return;
    }

    if (!turnstileToken && !turnstileError) {
      setError(t("errorCaptcha"));
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, turnstileToken: turnstileToken || "" }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 403) {
          setError(t("errorCaptcha"));
        } else {
          setError(t(authErrorKey(data.error)));
          if (data.error === "EMAIL_NOT_CONFIRMED") setUnconfirmedEmail(email);
        }
        turnstileRef.current?.reset();
        setTurnstileToken(null);
        return;
      }

      if (data.otpRequired === false) {
        router.push(hostNextPath(searchParams.get("next")));
        router.refresh();
      } else {
        setShowOtpModal(true);
      }
    } catch {
      setError(t("errorGeneric"));
      turnstileRef.current?.reset();
      setTurnstileToken(null);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = useCallback(async (otp: string) => {
    setOtpError(null);
    setOtpLoading(true);

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, otp }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.error === "code_expired") {
          setOtpError(t("otpExpired"));
        } else if (data.error === "invalid_code") {
          setOtpError(t("otpInvalid"));
        } else {
          setOtpError(t(authErrorKey(data.error)));
        }
        return;
      }

      router.push(hostNextPath(searchParams.get("next")));
      router.refresh();
    } catch {
      setOtpError(t("errorGeneric"));
    } finally {
      setOtpLoading(false);
    }
  }, [email, password, router, searchParams, t]);

  const handleResendOtp = useCallback(async () => {
    setOtpError(null);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json();
        setOtpError(t(authErrorKey(data.error)));
      }
    } catch {
      setOtpError(t("errorGeneric"));
    }
  }, [email, password, t]);

  const handleSendLink = async () => {
    if (!unconfirmedEmail) return;
    setLinkLoading(true);
    try {
      const res = await fetch("/api/auth/send-magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: unconfirmedEmail }),
      });
      if (!res.ok) {
        setError(t("errorGeneric"));
        return;
      }
      setError(null);
      setLinkSentTo(unconfirmedEmail);
      setUnconfirmedEmail(null);
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setLinkLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-earth-50 px-4">
      {showOtpModal && (
        <OtpModal
          email={email}
          onVerify={handleVerifyOtp}
          onResend={handleResendOtp}
          onClose={() => { setShowOtpModal(false); setOtpError(null); }}
          error={otpError}
          loading={otpLoading}
        />
      )}
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-2">
          <h1 className="font-serif text-3xl leading-tight text-earth-900">{t('signIn')}</h1>
          <p className="text-sm text-earth-600">{t("hostDashboard")}</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t("signIn")}</CardTitle>
            <CardDescription>
              {t("signInDesc")}
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleLogin}>
            <CardContent className="space-y-4 mb-5">
              {error && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}
              {unconfirmedEmail && (
                <Button type="button" variant="outline" disabled={linkLoading} onClick={handleSendLink} className="h-11 w-full rounded-full">
                  {linkLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("magicLinkButton")}
                </Button>
              )}
              {linkSentTo && (
                <p role="status" className="rounded-lg bg-brand-50 px-3 py-2 text-sm break-words text-brand-700">
                  {t("magicLinkSent", { email: linkSentTo })}
                </p>
              )}
              <div className="space-y-1.5">
                <label htmlFor="email" className="text-[13px] font-medium text-earth-700">{t("email")} <span className="text-red-500">*</span></label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-earth-600" size={16} />
                  <Input
                    id="email"
                    type="email"
                    placeholder={t("emailPlaceholder")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => setTouched(prev => new Set([...prev, "email"]))}
                    required
                    autoComplete="email"
                    className={`!pl-10 p-3.5 !h-auto rounded-xl !border ${touched.has("email") && !email.trim() ? "!border-red-400 hover:!border-red-500 focus-visible:!border-red-400" : "hover:!border-earth-700 focus-visible:!border-ring"} !bg-white transition-all text-sm font-medium text-earth-900 !shadow-none focus-visible:!ring-0`}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="text-[13px] font-medium text-earth-700">{t("password")} <span className="text-red-500">*</span></label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-earth-700 hover:text-earth-900"
                  >
                    {t("forgotPassword")}
                  </Link>
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => setTouched(prev => new Set([...prev, "password"]))}
                    required
                    autoComplete="current-password"
                    className={`pr-10 p-3.5 !h-auto rounded-xl !border ${touched.has("password") && !password ? "!border-red-400 hover:!border-red-500 focus-visible:!border-red-400" : "hover:!border-earth-700 focus-visible:!border-ring"} !bg-white transition-all text-sm font-medium text-earth-900 !shadow-none focus-visible:!ring-0`}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? t("hidePassword") : t("showPassword")} onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-earth-600 hover:text-earth-700"
                    tabIndex={-1}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <div className="flex justify-center">
                <Turnstile
                  ref={turnstileRef}
                  siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!}
                  onSuccess={(token) => setTurnstileToken(token)}
                  onExpire={() => setTurnstileToken(null)}
                  onError={() => { setTurnstileToken(null); setTurnstileError(true); }}
                  options={{ theme: "light", size: "normal" }}
                />
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button
                type="submit"
                className="w-full bg-brand text-white px-10 py-6 rounded-full font-bold text-sm hover:bg-brand-hover transition-colors"
                disabled={loading || (!turnstileToken && !turnstileError)}
              >
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("signInButton")}
              </Button>

              <p className="text-center text-sm text-earth-600">
                {t("noAccount")}{" "}
                <Link
                  href="/register"
                  className="font-medium text-earth-900 hover:text-earth-800"
                >
                  {t("register")}
                </Link>
              </p>
            </CardFooter>
          </form>
        </Card>
      </div>
    </main>
  );
}
