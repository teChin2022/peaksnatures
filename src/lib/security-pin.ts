import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createRateLimiter } from "@/lib/rate-limit";

/**
 * PIN tries per host, shared by every route that checks the security PIN
 * (reveal-sensitive, update-sensitive, security-pin PUT, delete-account). A
 * 4-digit PIN has 10,000 values; at 5 tries per 15 minutes guessing it takes
 * weeks, while a host who mistypes still gets in. Keyed by user id, not IP: the
 * attacker this stops already holds the host's session (audit F-13).
 */
const pinAttemptLimit = createRateLimiter({
  limit: 5,
  windowMs: 15 * 60_000,
  name: "security-pin",
});

/**
 * null when the PIN is right, else the reply to send. A try is counted before the
 * check, so guesses sent all at once cannot slip past the limit, and given back
 * when it was right: a host who saves often is not locked out.
 */
export async function refusePin(userId: string, pin: string, hash: string): Promise<NextResponse | null> {
  const bucket = `pin:${userId}`;
  const limited = await pinAttemptLimit.checkKey(bucket);
  if (limited) return limited;
  if (!(await bcrypt.compare(pin, hash))) {
    return NextResponse.json({ error: "Incorrect PIN" }, { status: 403 });
  }
  await pinAttemptLimit.refundKey(bucket);
  return null;
}
