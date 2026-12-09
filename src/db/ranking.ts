import type { SQLiteDatabase } from './types';
import { isoDate } from '@/lib/dates';
import type { Rating } from '@/lib/constants';
import {
  activityScore,
  assignRanks,
  fitWeb,
  fitWeight,
  normalizeComparison,
  scoreInfo,
  type ActivityDay,
  type Comparison,
  type RankedRow,
  type ScoreInfo,
} from '@/lib/ranking';

const now = () => new Date().toISOString();

/** Every placed score in one rating (personal by default). */
export function listRanking(db: SQLiteDatabase, kind: Rating = 'personal') {
  return db.getAllAsync<RankedRow>('SELECT person_id, base, act_at, ranked_at FROM rankings WHERE kind = ?', kind);
}

/**
 * Set someone's score directly, with their activity right now. 0 ("not close anymore") also
 * forgets their comparisons, so old answers don't lift them back up.
 */
export async function setPlacement(db: SQLiteDatabase, personId: number, score: number, activity: number, kind: Rating = 'personal') {
  await db.runAsync(
    `INSERT INTO rankings (person_id, kind, base, act_at, ranked_at, prior) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (person_id, kind) DO UPDATE SET base = excluded.base, act_at = excluded.act_at, ranked_at = excluded.ranked_at, prior = excluded.prior`,
    personId, kind, score, activity, now(), score,
  );
  if (score === 0) await forgetComparisons(db, personId, kind);
}

const forgetComparisons = (db: SQLiteDatabase, personId: number, kind: Rating) =>
  db.runAsync('DELETE FROM comparisons WHERE (a = ? OR b = ?) AND kind = ?', personId, personId, kind);

/**
 * You typed their score yourself. It sticks exactly as typed: their old comparisons are
 * forgotten (otherwise the next refit would pull them back), and it drifts with activity from now.
 */
export async function setScoreByHand(db: SQLiteDatabase, personId: number, score: number, activity: number, kind: Rating = 'personal') {
  const s = Math.round(Math.max(0, Math.min(10, score)) * 100) / 100;
  await forgetComparisons(db, personId, kind);
  await setPlacement(db, personId, s, activity, kind);
}

/** Forget a placement and their comparisons: they go back to an estimate from activity. */
export async function removeRanking(db: SQLiteDatabase, personId: number, kind: Rating = 'personal') {
  await db.runAsync('DELETE FROM rankings WHERE person_id = ? AND kind = ?', personId, kind);
  await forgetComparisons(db, personId, kind);
}

/* ---------------- the comparison web ---------------- */

export function listComparisons(db: SQLiteDatabase, kind: Rating = 'personal') {
  return db.getAllAsync<Comparison>('SELECT a, b, result FROM comparisons WHERE kind = ?', kind);
}

/** Save one answer (from x's point of view). Answering the same pair again replaces the old answer. */
export async function recordComparison(db: SQLiteDatabase, x: number, y: number, outcome: 'x' | 'y' | 'tie', kind: Rating = 'personal'): Promise<Comparison> {
  const c = normalizeComparison(x, y, outcome);
  await db.runAsync(
    `INSERT INTO comparisons (a, b, kind, result, at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (a, b, kind) DO UPDATE SET result = excluded.result, at = excluded.at`,
    c.a, c.b, kind, c.result, now(),
  );
  return c;
}

/**
 * Update scores after an answer: everyone in the web moves as little as possible, from their
 * score right now, so that all your answers hold (see fitWeb). People in many answers are
 * settled and move less. `scores` gives each person's current score and activity. `touched` are
 * the people in the answer just given: their activity is re-measured from now, like a fresh
 * placement (their score itself doesn't jump). Returns the saved rows.
 */
export async function refitWeb(db: SQLiteDatabase, scores: Map<number, ScoreInfo>, touched: number[], kind: Rating = 'personal'): Promise<Map<number, RankedRow>> {
  const comparisons = await listComparisons(db, kind);
  const rows = new Map((await listRanking(db, kind)).map((r) => [r.person_id, r]));
  const start = new Map<number, number>();
  const answers = new Map<number, number>();
  for (const c of comparisons)
    for (const id of [c.a, c.b]) {
      answers.set(id, (answers.get(id) ?? 0) + 1);
      start.set(id, scores.get(id)?.score ?? rows.get(id)?.base ?? 0);
    }
  const fitted = fitWeb(start, comparisons, (id) => fitWeight(rows.has(id), answers.get(id)! - (touched.includes(id) ? 1 : 0)));
  const t = now();
  const out = new Map<number, RankedRow>();
  await db.withTransactionAsync(async () => {
    for (const [id, score] of fitted) {
      const r = rows.get(id);
      const info = scores.get(id);
      const activity = info?.activity ?? 0;
      const fresh = !r || touched.includes(id);
      // Untouched people keep drifting with activity: store their score without the drift.
      const base = fresh ? score : Math.round((score - (info?.drift ?? 0)) * 100) / 100;
      const row: RankedRow = { person_id: id, base, act_at: fresh ? activity : r.act_at, ranked_at: fresh ? t : r.ranked_at };
      if (r && !fresh && Math.abs(r.base - base) < 0.005) continue;
      await db.runAsync(
        `INSERT INTO rankings (person_id, kind, base, act_at, ranked_at, prior) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (person_id, kind) DO UPDATE SET base = excluded.base, act_at = excluded.act_at, ranked_at = excluded.ranked_at`,
        id, kind, base, row.act_at, row.ranked_at, start.get(id)!,
      );
      out.set(id, row);
    }
  });
  return out;
}

/* ---------------- activity ---------------- */

/** Daily totals per person (all sources combined) for the last two years. */
export async function activityByPerson(db: SQLiteDatabase): Promise<Map<number, ActivityDay[]>> {
  const since = new Date();
  since.setFullYear(since.getFullYear() - 2);
  const rows = await db.getAllAsync<ActivityDay & { person_id: number }>(
    `SELECT person_id, day, SUM(messages) AS messages, SUM(calls) AS calls, SUM(call_seconds) AS call_seconds
     FROM interactions WHERE day >= ? GROUP BY person_id, day`,
    isoDate(since),
  );
  const out = new Map<number, ActivityDay[]>();
  for (const r of rows) {
    const list = out.get(r.person_id) ?? [];
    list.push(r);
    out.set(r.person_id, list);
  }
  return out;
}

export interface ActivitySummary {
  messages90: number;
  calls90: number;
  callSeconds90: number;
  messagesAll: number;
  callsAll: number;
  callSecondsAll: number;
  lastDay: string | null;
  days: ActivityDay[];
}

export async function activitySummary(db: SQLiteDatabase, personId: number): Promise<ActivitySummary> {
  const days = await db.getAllAsync<ActivityDay>(
    `SELECT day, SUM(messages) AS messages, SUM(calls) AS calls, SUM(call_seconds) AS call_seconds
     FROM interactions WHERE person_id = ? GROUP BY day ORDER BY day`,
    personId,
  );
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const c = isoDate(cutoff);
  const s: ActivitySummary = { messages90: 0, calls90: 0, callSeconds90: 0, messagesAll: 0, callsAll: 0, callSecondsAll: 0, lastDay: null, days };
  for (const d of days) {
    s.messagesAll += d.messages;
    s.callsAll += d.calls;
    s.callSecondsAll += d.call_seconds;
    if (d.day >= c) {
      s.messages90 += d.messages;
      s.calls90 += d.calls;
      s.callSeconds90 += d.call_seconds;
    }
    s.lastDay = d.day;
  }
  return s;
}

/** Log a call or hangout by hand ("we got dinner, 2 hours"). Adds to anything already logged that day. */
export async function logInteraction(db: SQLiteDatabase, personId: number, day: string, minutes: number) {
  await db.runAsync(
    `INSERT INTO interactions (person_id, day, source, messages, calls, call_seconds) VALUES (?, ?, 'manual', 0, 1, ?)
     ON CONFLICT (person_id, day, source) DO UPDATE SET calls = calls + 1, call_seconds = call_seconds + excluded.call_seconds`,
    personId, day, Math.round(minutes * 60),
  );
  await db.runAsync(
    'UPDATE people SET last_contacted = ?, updated_at = ? WHERE id = ? AND (last_contacted IS NULL OR last_contacted < ?)',
    day, now(), personId, day,
  );
}

/**
 * Replace everything one export says about these people. Re-importing a newer export of the
 * same app therefore never double-counts; hand-logged hangouts ('manual') are never touched.
 */
export async function replaceInteractions(db: SQLiteDatabase, source: string, perPerson: Map<number, ActivityDay[]>) {
  await db.withTransactionAsync(async () => {
    for (const [personId, days] of perPerson) {
      await db.runAsync('DELETE FROM interactions WHERE person_id = ? AND source = ?', personId, source);
      for (const d of days) {
        await db.runAsync(
          'INSERT INTO interactions (person_id, day, source, messages, calls, call_seconds) VALUES (?, ?, ?, ?, ?, ?)',
          personId, d.day, source, d.messages, d.calls, d.call_seconds,
        );
      }
      const last = days.reduce<string | null>((m, d) => (m === null || d.day > m ? d.day : m), null);
      if (last)
        await db.runAsync(
          'UPDATE people SET last_contacted = ? WHERE id = ? AND (last_contacted IS NULL OR last_contacted < ?)',
          last, personId, last,
        );
    }
  });
}

/**
 * Score for everyone in `people` in one rating (personal by default), with `rank` set among all
 * of them. Pass everyone in that rating (not a filtered list) when the rank number matters.
 * Hearts (closeness) only feed the personal estimate.
 */
export async function loadScores(
  db: SQLiteDatabase,
  people: { id: number; closeness: number; last_contacted: string | null }[],
  today = new Date(),
  kind: Rating = 'personal',
): Promise<Map<number, ScoreInfo>> {
  const rows = new Map((await listRanking(db, kind)).map((r) => [r.person_id, r]));
  const activity = await activityByPerson(db);
  const out = new Map<number, ScoreInfo>();
  for (const p of people) {
    const act = activityScore(activity.get(p.id) ?? [], p.last_contacted, today);
    const row = rows.get(p.id);
    // Placements carried over from before activity was tracked start drifting from today.
    if (row && row.act_at === null) {
      row.act_at = act;
      await db.runAsync('UPDATE rankings SET act_at = ? WHERE person_id = ? AND kind = ?', act, p.id, kind);
    }
    out.set(p.id, scoreInfo({ row, hearts: kind === 'personal' ? p.closeness : 0, activity: act }));
  }
  assignRanks(out);
  return out;
}
