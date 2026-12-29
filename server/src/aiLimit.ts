// Daily limit on AI features per person, so a shared server can't run up a big OpenAI bill.
//   AI_DAILY_LIMIT=5              (each of tailor / answers, per person per day; default 5)
//   AI_UNLIMITED_EMAILS=a@b.com   (comma-separated accounts with no limit, e.g. yours)
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";
import type { User } from "./auth.js";

export type AiKind = "tailor" | "answers" | "inbox" | "prep" | "interview";

export interface AiUsageStore {
  // Adds one use and returns the new count for today. Done in one statement, so two
  // requests at the same moment can't both slip under the limit.
  increment(userId: number, kind: AiKind): Promise<number>;
  undo(userId: number, kind: AiKind): Promise<void>; // the AI call failed: give the use back
}

export function pgAiUsageStore(pool: pg.Pool): AiUsageStore {
  return {
    async increment(userId, kind) {
      const { rows } = await pool.query(
        `INSERT INTO ai_usage (user_id, day, kind, count) VALUES ($1, current_date, $2, 1)
         ON CONFLICT (user_id, day, kind) DO UPDATE SET count = ai_usage.count + 1
         RETURNING count`,
        [userId, kind],
      );
      return rows[0].count;
    },
    async undo(userId, kind) {
      await pool.query("UPDATE ai_usage SET count = greatest(count - 1, 0) WHERE user_id = $1 AND day = current_date AND kind = $2", [userId, kind]);
    },
  };
}

export interface AiLimitConfig {
  perDay: number;
  unlimited: Set<string>;
  perKind?: Partial<Record<AiKind, number>>; // a different daily limit for some features
}

export function aiLimitConfig(env = process.env): AiLimitConfig {
  const n = Number.parseInt(env.AI_DAILY_LIMIT ?? "", 10);
  return {
    perDay: Number.isFinite(n) && n >= 0 ? n : 5,
    // Interview practice uses one AI call per question set and one per answer: ~6 per mock interview.
    perKind: { interview: (() => { const v = Number.parseInt(env.INTERVIEW_DAILY_LIMIT ?? "", 10); return Number.isFinite(v) && v >= 0 ? v : 40; })() },
    unlimited: new Set((env.AI_UNLIMITED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
  };
}

// Middleware: counts one use; if over the limit, answers 429 instead of calling the AI.
// If the request then fails (4xx/5xx), the use is given back.
export function aiLimit(store: AiUsageStore, kind: AiKind, config: AiLimitConfig) {
  return async (_req: Request, res: Response, next: NextFunction) => {
    const user = res.locals.user as User;
    if (config.unlimited.has(user.email)) return next();
    try {
      const used = await store.increment(user.id, kind);
      const limit = config.perKind?.[kind] ?? config.perDay;
      if (used > limit) {
        await store.undo(user.id, kind);
        const what = kind === "tailor" ? "resume tailorings" : kind === "prep" ? "interview preps" : kind === "interview" ? "interview practice steps" : "AI answer drafts";
        return void res.status(429).json({ error: `Daily limit reached: ${limit} ${what} per day. It resets at midnight.` });
      }
      res.on("finish", () => {
        if (res.statusCode >= 400) void store.undo(user.id, kind).catch(() => {});
      });
      next();
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  };
}
