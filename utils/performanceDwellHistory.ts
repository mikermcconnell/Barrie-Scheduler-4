/**
 * Compact per-day operator dwell series kept in the report snapshot, and the
 * weekly roll-up the daily email ranks against.
 */

/** Dwell before this date predates the current detection logic. */
export const DWELL_HISTORY_START_DATE = '2026-03-09';
/** Weeks compared against: everything since the start date, capped to a rolling year. */
export const DWELL_COMPARISON_WEEKS = 52;
/** Weeks with fewer days of data than this are left out (missing imports). */
const MIN_DAYS_PER_WEEK = 5;
/** Earlier weeks needed before a percentile is shown. */
const MIN_COMPARISON_WEEKS = 4;
const TREND_WEEKS = 4;
/** Routes left out of operator dwell: Route 900 is the RVH Staff Shuttle, not regular service. */
export const DWELL_EXCLUDED_ROUTE_IDS: readonly string[] = ['900'];

export function isDwellExcludedRoute(routeId: string | null | undefined): boolean {
  return DWELL_EXCLUDED_ROUTE_IDS.includes(String(routeId ?? '').trim());
}

export interface DwellHistoryDay {
  date: string;
  dayType: string;
  /** Moderate and high dwell, minutes. */
  reportableDwellMinutes: number;
  /** Trips in operator dwell scope (excluded routes left out). */
  tripCount: number;
  /** Trips the dwell check measured (tripCount scaled by dwell coverage); absent in older snapshots. */
  coveredTripCount?: number;
}

interface DwellSourceIncident {
  routeId?: string;
  severity: string;
  trackedDwellSeconds: number;
}

interface DwellSourceDay {
  date: string;
  dayType: string;
  system: { tripCount: number };
  byRoute?: { routeId: string; tripCount: number }[];
  byOperatorDwell?: {
    incidents?: DwellSourceIncident[];
    totalReportableDwellMinutes?: number;
    totalTrackedDwellMinutes?: number;
    /** Stop visits the dwell check used: not in-between, tripper or detour. */
    totalStopVisits?: number;
    /** Trips on excluded routes (Route 900); stored from the import, absent on older days. */
    excludedRouteTrips?: number;
    /** Non-in-between stop rows on excluded routes, left out of the coverage base. */
    excludedRouteRecords?: number;
  };
  dataQuality?: { totalRecords: number; inBetweenFiltered: number };
}

/**
 * Share of stop visits (in-between stops aside) that the dwell check could measure, 0–1.
 * STREETS detour and tripper rows are skipped by the dwell check, so long detours lower this.
 * Null when the day lacks the counts.
 */
export function dwellCoverageShare(day: DwellSourceDay): number | null {
  const visits = day.byOperatorDwell?.totalStopVisits;
  const quality = day.dataQuality;
  if (typeof visits !== 'number' || !quality) return null;
  const eligible = quality.totalRecords - quality.inBetweenFiltered - (day.byOperatorDwell?.excludedRouteRecords ?? 0);
  if (eligible <= 0) return null;
  return Math.min(1, visits / eligible);
}

/** Trips on routes left out of operator dwell; falls back to route rows for days imported before the exclusion. */
export function dwellExcludedTrips(day: DwellSourceDay): number {
  const stored = day.byOperatorDwell?.excludedRouteTrips;
  if (typeof stored === 'number') return stored;
  return (day.byRoute ?? [])
    .filter(route => isDwellExcludedRoute(route.routeId))
    .reduce((sum, route) => sum + route.tripCount, 0);
}

/** Trips in operator dwell scope: all trips less excluded routes. */
export function dwellScopeTrips(day: DwellSourceDay): number {
  return Math.max(0, day.system.tripCount - dwellExcludedTrips(day));
}

/** Trips the dwell check measured: in-scope trips scaled by its coverage, or all in-scope trips when coverage is unknown. */
export function dwellCoveredTrips(day: DwellSourceDay): number {
  const share = dwellCoverageShare(day);
  const trips = dwellScopeTrips(day);
  return share === null ? trips : trips * share;
}

/** Moderate and high dwell for one day, falling back to stored totals when incidents were stripped. */
export function dayReportableDwellMinutes(day: DwellSourceDay): number {
  const dwell = day.byOperatorDwell;
  if (!dwell) return 0;
  const incidents = dwell.incidents ?? [];
  if (incidents.length > 0) {
    return incidents
      .filter(incident => incident.severity === 'moderate' || incident.severity === 'high')
      .filter(incident => !isDwellExcludedRoute(incident.routeId))
      .reduce((sum, incident) => sum + incident.trackedDwellSeconds, 0) / 60;
  }
  return dwell.totalReportableDwellMinutes ?? dwell.totalTrackedDwellMinutes ?? 0;
}

export function buildDwellHistory(days: DwellSourceDay[]): DwellHistoryDay[] {
  return days
    .filter(day => day.date >= DWELL_HISTORY_START_DATE && !!day.byOperatorDwell && day.system.tripCount > 0)
    .map(day => ({
      date: day.date,
      dayType: day.dayType,
      reportableDwellMinutes: Math.round(dayReportableDwellMinutes(day) * 10) / 10,
      tripCount: dwellScopeTrips(day),
      coveredTripCount: Math.round(dwellCoveredTrips(day) * 10) / 10,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface DwellWeek {
  /** Monday. */
  weekStart: string;
  /** Sunday. */
  weekEnd: string;
  days: number;
  dwellHours: number;
  /** Trips the dwell check measured; the rate divides by this. */
  trips: number;
  /** Share of all trips the dwell check measured, 0–1. */
  coverageShare: number;
  /** Moderate and high dwell minutes per 100 trips. */
  minutesPer100Trips: number;
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function mondayOf(date: string): string {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return shiftDate(date, -((weekday + 6) % 7));
}

/** Complete Monday–Sunday weeks ending on or before `latestDate`, oldest first. */
export function buildDwellWeeks(history: DwellHistoryDay[], latestDate: string): DwellWeek[] {
  const byWeek = new Map<string, DwellHistoryDay[]>();
  for (const day of history) {
    if (day.date > latestDate) continue;
    const weekStart = mondayOf(day.date);
    byWeek.set(weekStart, [...(byWeek.get(weekStart) ?? []), day]);
  }

  return [...byWeek.entries()]
    .map(([weekStart, days]) => ({ weekStart, weekEnd: shiftDate(weekStart, 6), days }))
    .filter(week => week.weekEnd <= latestDate && week.days.length >= MIN_DAYS_PER_WEEK)
    .map(({ weekStart, weekEnd, days }) => {
      const minutes = days.reduce((sum, day) => sum + day.reportableDwellMinutes, 0);
      const allTrips = days.reduce((sum, day) => sum + day.tripCount, 0);
      const trips = days.reduce((sum, day) => sum + (day.coveredTripCount ?? day.tripCount), 0);
      return {
        weekStart,
        weekEnd,
        days: days.length,
        dwellHours: minutes / 60,
        trips,
        coverageShare: allTrips > 0 ? trips / allTrips : 1,
        minutesPer100Trips: trips > 0 ? (minutes / trips) * 100 : 0,
      };
    })
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

export interface WeeklyDwellSummary {
  /** Weeks in the comparison window, oldest first; the last is the reported week. */
  weeks: DwellWeek[];
  lastWeek: DwellWeek;
  /** Share of earlier weeks with a lower rate than the reported week, 0–100. */
  percentile: number;
  medianPer100Trips: number;
  /** Change in the 4-week average rate vs the 4 weeks before, percent; null without 8 weeks. */
  trendPercent: number | null;
  recentAvgPer100Trips: number | null;
  priorAvgPer100Trips: number | null;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Ranks the latest complete week; null until there are enough earlier weeks to compare. */
export function summarizeWeeklyDwell(history: DwellHistoryDay[], latestDate: string): WeeklyDwellSummary | null {
  const weeks = buildDwellWeeks(history, latestDate).slice(-DWELL_COMPARISON_WEEKS);
  if (weeks.length < MIN_COMPARISON_WEEKS + 1) return null;

  const lastWeek = weeks[weeks.length - 1];
  const earlier = weeks.slice(0, -1);
  const lower = earlier.filter(week => week.minutesPer100Trips < lastWeek.minutesPer100Trips).length;
  const hasTrend = weeks.length >= TREND_WEEKS * 2;
  const recentAvg = hasTrend ? average(weeks.slice(-TREND_WEEKS).map(week => week.minutesPer100Trips)) : null;
  const priorAvg = hasTrend
    ? average(weeks.slice(-TREND_WEEKS * 2, -TREND_WEEKS).map(week => week.minutesPer100Trips))
    : null;

  return {
    weeks,
    lastWeek,
    percentile: Math.round((lower / earlier.length) * 100),
    medianPer100Trips: median(weeks.map(week => week.minutesPer100Trips)),
    trendPercent: recentAvg !== null && priorAvg ? ((recentAvg - priorAvg) / priorAvg) * 100 : null,
    recentAvgPer100Trips: recentAvg,
    priorAvgPer100Trips: priorAvg,
  };
}
