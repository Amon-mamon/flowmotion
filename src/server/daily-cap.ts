import "server-only";

import { ApiError } from "@/server/http";
import { logServerError } from "@/server/log";
import { hitViaDatabase, refundViaDatabase, type RateLimitHit, type RateLimitRefund } from "@/server/rate-limit";

/**
 * Per-user daily caps (abuse protection, not billing; contract section 6,
 * security.md section 5). Counted in `rate_limits` under
 * `daily:<kind>:<user_id>:<yyyy-mm-dd>` (UTC). Not a plan limit.
 */

export type DailyCapKind = "analyze" | "generate";

export const DAILY_CAPS: Readonly<Record<DailyCapKind, number>> = { analyze: 10, generate: 30 };

const NOUN: Readonly<Record<DailyCapKind, string>> = { analyze: "analyses", generate: "generations" };

export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function dailyCapKey(kind: DailyCapKind, userId: string, nowMs: number): string {
  return `daily:${kind}:${userId}:${utcDay(nowMs)}`;
}

export function dailyCapMessage(kind: DailyCapKind): string {
  return `Daily limit of ${DAILY_CAPS[kind]} ${NOUN[kind]} reached. It resets at 00:00 UTC.`;
}

/**
 * Consumes `count` units of today's cap; throws DAILY_CAP_REACHED (429) when
 * any unit is over the cap. A database failure fails closed (INTERNAL).
 */
export async function enforceDailyCap(
  userId: string,
  kind: DailyCapKind,
  count = 1,
  options: { hit?: RateLimitHit; now?: number } = {},
): Promise<void> {
  const key = dailyCapKey(kind, userId, options.now ?? Date.now());
  const hit = options.hit ?? hitViaDatabase;
  for (let i = 0; i < count; i += 1) {
    let allowed: boolean;
    try {
      allowed = await hit(key, DAILY_CAPS[kind]);
    } catch (error) {
      logServerError("daily-cap", error);
      throw new ApiError("INTERNAL");
    }
    if (!allowed) throw new ApiError("DAILY_CAP_REACHED", dailyCapMessage(kind));
  }
}

/** Lets the caller take back the units of a request that failed after the cap passed. */
export interface DailyCapGrant {
  refund(): Promise<void>;
}

/**
 * Generate cap (D-67, S3b-5 / R3b-1): consumes `count` units, and a request
 * that fails never keeps any. On refusal (DAILY_CAP_REACHED) or a failed hit
 * (INTERNAL; the failed hit itself is unknown, so it is not counted) it first
 * runs `onRefused` (the route deletes this request's flows there) and gives
 * back every unit it added only when that cleanup succeeded: if the rows
 * could not be removed, the units stay used so the rows can never count as
 * free. On success it returns a grant whose `refund()` gives back all
 * `count` units (used when the job insert fails afterwards). Refunds go
 * through `refundViaDatabase` (compare-and-swap, no new SQL function); a
 * failed refund is logged and never changes the response (residual: those
 * units stay used until the UTC day ends; the cap is never exceeded).
 */
export async function consumeDailyCapAllOrNothing(
  userId: string,
  kind: DailyCapKind,
  count: number,
  options: {
    hit?: RateLimitHit;
    refund?: RateLimitRefund;
    now?: number;
    /** Cleanup before any refund; resolves false when it failed (then nothing is refunded). */
    onRefused?: () => Promise<boolean>;
  } = {},
): Promise<DailyCapGrant> {
  const key = dailyCapKey(kind, userId, options.now ?? Date.now());
  const hit = options.hit ?? hitViaDatabase;
  const refund = options.refund ?? refundViaDatabase;
  const giveBack = async (units: number) => {
    if (units === 0) return;
    try {
      await refund(key, units);
    } catch (error) {
      logServerError("daily-cap.refund", error);
    }
  };
  let added = 0;
  const refuse = async (error: ApiError): Promise<never> => {
    const cleaned = options.onRefused === undefined ? true : await options.onRefused();
    if (cleaned) await giveBack(added);
    throw error;
  };
  for (let i = 0; i < count; i += 1) {
    let allowed: boolean;
    try {
      allowed = await hit(key, DAILY_CAPS[kind]);
    } catch (error) {
      logServerError("daily-cap", error);
      return refuse(new ApiError("INTERNAL"));
    }
    // `rate_limit_hit` increments even when it answers "over the cap".
    added += 1;
    if (!allowed) return refuse(new ApiError("DAILY_CAP_REACHED", dailyCapMessage(kind)));
  }
  return { refund: () => giveBack(count) };
}
