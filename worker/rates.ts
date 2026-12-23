import type { Day } from "../shared/dates.ts";
import { rateSourceSchema } from "../shared/schemas.ts";

const SOURCE = "https://open.er-api.com/v6/latest/AED";
const TWICE_A_DAY = 12 * 60 * 60_000;
const FIRST_RATE_RETRY = 5 * 60_000;

export interface MarketRate {
  rate: number;
  day: Day;
}

export const latestRate = (db: D1Database) =>
  db.prepare("SELECT rate, day FROM market_rates ORDER BY day DESC LIMIT 1").first<MarketRate>();

export const listRates = async (db: D1Database): Promise<MarketRate[]> =>
  (await db.prepare("SELECT day, rate FROM market_rates ORDER BY day").all<MarketRate>()).results;

/** Asks the source at most twice a day. If it fails, the last saved rate stays in use. */
export async function refreshRate(db: D1Database, today: Day, hasRate: boolean, now: number): Promise<void> {
  // Claiming the check first means two devices opening together ask only once.
  const claim = await db
    .prepare("UPDATE rate_check SET at = ? WHERE id = 1 AND at <= ?")
    .bind(now, now - (hasRate ? TWICE_A_DAY : FIRST_RATE_RETRY))
    .run();
  if (claim.meta.changes === 0) return;

  try {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`The source answered ${response.status}.`);
    const { rates } = rateSourceSchema.parse(await response.json());
    await db
      .prepare(
        `INSERT INTO market_rates (day, rate, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT (day) DO UPDATE SET rate = excluded.rate, fetched_at = excluded.fetched_at`,
      )
      .bind(today, rates.INR, now)
      .run();
  } catch (error) {
    console.warn("Could not refresh the exchange rate.", error);
  }
}
