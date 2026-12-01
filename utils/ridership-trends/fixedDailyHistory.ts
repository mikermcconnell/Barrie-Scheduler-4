import historyJson from './fixedDailyHistory.2026.json';

/**
 * Daily STREETS boardings (Conventional) for 2026 days before the ridership projection
 * cutover on 2026-08-01. Extracted once from the stored STREETS month files, which are too
 * large to read on every report. The monthly email uses it only for the day-type averages.
 * January 2026 has no STREETS file; February to July have gaps where no file day exists.
 */
export const FIXED_DAILY_HISTORY: Readonly<Record<string, number>> = historyJson;
