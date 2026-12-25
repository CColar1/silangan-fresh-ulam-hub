/**
 * Asia/Manila (PHT, UTC+8) nightly cutoff & next-morning delivery date helpers.
 * Orders lock at 19:30 PHT (default) for next-morning delivery.
 */

const PHT_OFFSET_MS = 8 * 60 * 60 * 1000;

export interface CutoffSchedule {
  /** YYYY-MM-DD in Asia/Manila for the active preorder delivery morning */
  deliveryDate: string;
  /** Exact UTC Date when the current preorder window locks */
  cutoffDate: Date;
  /** True if current PHT time is past today's cutoff (rolling to the day after tomorrow) */
  isPastTodayCutoff: boolean;
  /** Milliseconds remaining until `cutoffDate` */
  remainingMs: number;
}

export function parseCutoffTime(cutoffTimePht: string): { hours: number; minutes: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(cutoffTimePht.trim());
  if (!match) return { hours: 19, minutes: 30 };
  const hours = Math.min(23, Math.max(0, Number(match[1])));
  const minutes = Math.min(59, Math.max(0, Number(match[2])));
  return { hours, minutes };
}

/**
 * Computes the active preorder cutoff timestamp and target morning delivery date in PHT.
 * - Before 19:30 PHT on Day D -> cutoff is Day D 19:30 PHT, deliveryDate is Day D+1.
 * - At/after 19:30 PHT on Day D -> cutoff rolls to Day D+1 19:30 PHT, deliveryDate is Day D+2.
 */
export function getActiveCutoffSchedule(
  cutoffTimePht = "19:30",
  now: Date = new Date()
): CutoffSchedule {
  const { hours, minutes } = parseCutoffTime(cutoffTimePht);

  // Shift UTC ms into PHT wall clock components using UTC getters
  const phtWall = new Date(now.getTime() + PHT_OFFSET_MS);
  const year = phtWall.getUTCFullYear();
  const month = phtWall.getUTCMonth();
  const day = phtWall.getUTCDate();

  const todayCutoffUtcMs =
    Date.UTC(year, month, day, hours, minutes, 0, 0) - PHT_OFFSET_MS;

  const isPastTodayCutoff = now.getTime() >= todayCutoffUtcMs;
  const cutoffUtcMs = isPastTodayCutoff
    ? todayCutoffUtcMs + 24 * 60 * 60 * 1000
    : todayCutoffUtcMs;

  // Delivery date is the morning after the cutoff date
  const deliveryPhtWall = new Date(cutoffUtcMs + PHT_OFFSET_MS + 24 * 60 * 60 * 1000);
  const deliveryDate = formatYmdUtc(deliveryPhtWall);

  return {
    deliveryDate,
    cutoffDate: new Date(cutoffUtcMs),
    isPastTodayCutoff,
    remainingMs: Math.max(0, cutoffUtcMs - now.getTime()),
  };
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

function formatYmdUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
