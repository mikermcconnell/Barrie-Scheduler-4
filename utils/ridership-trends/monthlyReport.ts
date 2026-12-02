import { getDefaultHolidayCalendar, type DefaultHoliday } from '../holidayServiceCalendar';
import type { TodRidershipProjectionV1 } from './tod';
import type {
    RidershipTrendBaselineV1,
    RidershipTrendProjectionV1,
} from './types';

export const MONTHLY_RIDERSHIP_REPORT_SCHEMA_VERSION = 2 as const;

export const MONTHLY_RIDERSHIP_SERVICE_KEYS = ['conventional', 'onDemand', 'specialized'] as const;
export type MonthlyRidershipServiceKey = typeof MONTHLY_RIDERSHIP_SERVICE_KEYS[number];

export const MONTHLY_RIDERSHIP_TREND_MONTHS = 13;

/** A service-month with more missing days than this stays partial instead of being estimated. */
export const MONTHLY_RIDERSHIP_MAX_ESTIMATED_DAYS = 3;
/** The fewest reported days of a day type that may support an estimate. */
const MIN_ESTIMATE_POOL_DAYS = 2;

export type MonthlyRidershipEstimateBasis = 'weekday' | 'saturday' | 'sunday';

/** A missing daily report filled with the same-month average of the matching day type. */
export interface MonthlyRidershipEstimatedDay {
    service: MonthlyRidershipServiceKey;
    date: string;
    riders: number;
    basis: MonthlyRidershipEstimateBasis;
    holiday: string | null;
}

export interface MonthlyRidershipSourceCoverage {
    observedDays: number;
    expectedDays: number;
    missingDates: string[];
    firstServiceDate: string | null;
    latestServiceDate: string | null;
    complete: boolean;
}

/** A current value, the same value one year earlier, and the change as a fraction (0.064 = +6.4%). */
export interface MonthlyRidershipComparison {
    current: number | null;
    priorYear: number | null;
    change: number | null;
}

export interface MonthlyRidershipTrendPoint {
    month: string;
    total: number | null;
    estimated: boolean;
}

export interface MonthlyRidershipServiceSummary {
    key: MonthlyRidershipServiceKey;
    label: string;
    description: string;
    /**
     * Riders this month. `coverage` is null for monthly sources (Specialized) and always
     * describes real reports only. `complete` is also true when estimates fill every gap.
     */
    month: MonthlyRidershipComparison & {
        complete: boolean;
        estimated: boolean;
        coverage: MonthlyRidershipSourceCoverage | null;
        /** True when the prior-year change comes from the source report's own percentage. */
        changeFromSourceReport: boolean;
    };
    yearToDate: MonthlyRidershipComparison & { estimated: boolean };
    trend: MonthlyRidershipTrendPoint[];
    weekdayAverage: MonthlyRidershipComparison & { supported: boolean; observedDays: number };
    /** `currentSource`: 'official' was entered by staff; 'scheduled' comes from the Master Schedule. */
    serviceHours: { current: number | null; priorYear: number | null; currentSource: 'official' | 'scheduled' | null };
    ridersPerServiceHour: MonthlyRidershipComparison;
}

/** Official monthly service hours entered by staff, keyed by service. */
export type MonthlyServiceHours = Partial<Record<MonthlyRidershipServiceKey, number>>;

export interface SpecializedMonthlyRidership {
    reportedTrips: number;
    /** Ridership as a percentage of the same month last year, as printed on the source report. */
    priorYearPercent: number | null;
}

export type MonthlyRidershipDayMix = Record<MonthlyRidershipEstimateBasis, number>;

/** Conventional riders on an average day of one type: the report month against the year so far. */
export interface MonthlyRidershipDayTypeAverage {
    basis: MonthlyRidershipEstimateBasis;
    current: number;
    currentDays: number;
    yearAverage: number;
    yearDays: number;
    change: number;
}

export interface MonthlyRidershipReportModel {
    schemaVersion: typeof MONTHLY_RIDERSHIP_REPORT_SCHEMA_VERSION;
    reportMonth: string;
    reportYear: number;
    month: number;
    generatedAt: string;
    services: MonthlyRidershipServiceSummary[];
    /**
     * Riders across every service that reported. The change covers `comparedServices` only.
     * `combinedPriorYear`: the prior-year figure is a workbook total that already includes On Demand,
     * so Conventional and On Demand are compared together and have no separate change.
     */
    total: MonthlyRidershipComparison & {
        estimated: boolean;
        reportedServices: MonthlyRidershipServiceKey[];
        comparedServices: MonthlyRidershipServiceKey[];
        combinedPriorYear: boolean;
    };
    /** `withheldForBasis`: workbook totals include On Demand and its daily reports do not cover the rest. */
    totalYearToDate: MonthlyRidershipComparison & {
        estimated: boolean;
        comparedServices: MonthlyRidershipServiceKey[];
        combinedPriorYear: boolean;
        withheldForBasis: boolean;
        /** Month whose On Demand count covers reported days only, because daily reports began part-way through it. */
        onDemandPartialMonth: string | null;
    };
    /** Conventional plus On Demand weekday riders against a PDF figure that combined them. Null without that figure. */
    combinedWeekdayAverage: MonthlyRidershipComparison | null;
    totalRidersPerServiceHour: MonthlyRidershipComparison;
    /** Estimated days behind the figures: listed for the report month, counted for other months. */
    estimates: {
        days: MonthlyRidershipEstimatedDay[];
        earlierThisYearDays: number;
        priorYearDays: number;
    };
    /** Report-month holidays with no service and no report from any daily source. */
    noServiceDays: Array<{ date: string; name: string }>;
    /** Daily-source coverage for the report month. */
    coverage: {
        scheduledRoutes: MonthlyRidershipSourceCoverage;
        onDemand: MonthlyRidershipSourceCoverage;
        complete: boolean;
    };
    /** Service days of each type in the report month and the same month one year earlier. */
    dayMix: {
        current: MonthlyRidershipDayMix;
        priorYear: MonthlyRidershipDayMix;
    };
    /**
     * Conventional daily averages for the report month against the report year from its first
     * reported day through the report month. Holidays are left out. A day type with no reported
     * day in either period has no row.
     */
    dayTypeAverages: {
        rows: MonthlyRidershipDayTypeAverage[];
        /** First month of the report year with a reported day; null without rows. */
        firstMonth: string | null;
    };
    /**
     * Conventional plus On Demand riders for the last 13 months and the same months one year
     * earlier. Workbook months already combine them, so both lines use one basis throughout.
     */
    trend: {
        months: string[];
        current: Array<number | null>;
        priorYear: Array<number | null>;
        /** Months on either line whose total includes estimated days. */
        estimatedMonths: string[];
        /** Month on either line whose On Demand count covers reported days only. */
        partialOnDemandMonth: string | null;
    };
}

/** On Demand daily reports began on August 23, 2026. */
export const ON_DEMAND_DAILY_START_MONTH = '2026-08';

const SERVICE_LABELS: Record<MonthlyRidershipServiceKey, { label: string; description: string }> = {
    conventional: { label: 'Conventional', description: 'Scheduled bus routes' },
    onDemand: { label: 'Transit ON Demand', description: 'On-demand zones' },
    specialized: { label: 'Specialized', description: 'Accessible door-to-door' },
};

export interface ResolvedMonth {
    total: number | null;
    complete: boolean;
    coverage: MonthlyRidershipSourceCoverage | null;
    estimatedDays: MonthlyRidershipEstimatedDay[];
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

function parseMonthKey(value: string): { year: number; month: number } {
    const match = MONTH_PATTERN.exec(value);
    if (!match) throw new Error('Report month must use YYYY-MM format.');
    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    if (!Number.isInteger(year) || month < 1 || month > 12) {
        throw new Error('Report month must use YYYY-MM format.');
    }
    return { year, month };
}

function monthKey(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, '0')}`;
}

function shiftMonth(year: number, month: number, offset: number): { year: number; month: number } {
    const date = new Date(Date.UTC(year, month - 1 + offset, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function enumerateMonthDates(year: number, month: number): string[] {
    return Array.from(
        { length: daysInMonth(year, month) },
        (_, index) => `${monthKey(year, month)}-${String(index + 1).padStart(2, '0')}`,
    );
}

function coverageForDates(expectedDates: readonly string[], observedDates: readonly string[]): MonthlyRidershipSourceCoverage {
    const observedSet = new Set(observedDates);
    const sortedObserved = [...observedSet].sort();
    const missingDates = expectedDates.filter(date => !observedSet.has(date));
    return {
        observedDays: sortedObserved.length,
        expectedDays: expectedDates.length,
        missingDates,
        firstServiceDate: sortedObserved[0] ?? null,
        latestServiceDate: sortedObserved.at(-1) ?? null,
        complete: expectedDates.length > 0 && missingDates.length === 0,
    };
}

function dayTypeOf(date: string): MonthlyRidershipEstimateBasis {
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (day === 0) return 'sunday';
    return day === 6 ? 'saturday' : 'weekday';
}

const holidayCalendarCache = new Map<string, Map<string, DefaultHoliday>>();

function holidayFor(date: string): DefaultHoliday | null {
    const year = date.slice(0, 4);
    let calendar = holidayCalendarCache.get(year);
    if (!calendar) {
        calendar = new Map(getDefaultHolidayCalendar(Number.parseInt(year, 10)).map(holiday => [holiday.date, holiday]));
        holidayCalendarCache.set(year, calendar);
    }
    return calendar.get(date) ?? null;
}

function isNoServiceHoliday(date: string): boolean {
    return holidayFor(date)?.serviceLevel === 'No Service';
}

/**
 * The ridership day type behind an estimate. Holidays follow the calendar, except Civic
 * Holiday: it runs a Sunday schedule, but its riders look closer to a Saturday.
 */
function estimateBasisFor(date: string): MonthlyRidershipEstimateBasis {
    const holiday = holidayFor(date);
    if (!holiday) return dayTypeOf(date);
    if (holiday.name === 'Civic Holiday') return 'saturday';
    return holiday.serviceLevel === 'Saturday' ? 'saturday' : holiday.serviceLevel === 'Weekday' ? 'weekday' : 'sunday';
}

/** A day counts toward a daily source unless it is a no-service holiday with no report. */
function expectedServiceDates(dates: readonly string[], valueFor: (date: string) => number | undefined): string[] {
    return dates.filter(date => !isNoServiceHoliday(date) || valueFor(date) !== undefined);
}

/** Counts service days by the schedule they run. No-service holidays are left out. */
function dayMixFor(dates: readonly string[]): MonthlyRidershipDayMix {
    const mix: MonthlyRidershipDayMix = { weekday: 0, saturday: 0, sunday: 0 };
    for (const date of dates) {
        const level = holidayFor(date)?.serviceLevel;
        if (level === 'No Service') continue;
        mix[level === 'Weekday' ? 'weekday' : level === 'Saturday' ? 'saturday' : level === 'Sunday' ? 'sunday' : dayTypeOf(date)] += 1;
    }
    return mix;
}

/** Daily scheduled hours by day type, from published Master Schedule trips. */
export type ScheduledDailyHours = Record<'Weekday' | 'Saturday' | 'Sunday', number>;

/** Transit ON Demand scheduled hours per day, supplied by the transit planner. Update here if service changes. */
export const ON_DEMAND_SCHEDULED_DAILY_HOURS: ScheduledDailyHours = { Weekday: 98.25, Saturday: 77.25, Sunday: 57 };

/** Scheduled hours for a month: daily hours for each day's service level, with holidays from the calendar. */
export function calculateScheduledMonthHours(dailyHours: ScheduledDailyHours, reportMonth: string): number {
    const { year, month } = parseMonthKey(reportMonth);
    return enumerateMonthDates(year, month).reduce((sum, date) => {
        const holiday = holidayFor(date);
        if (holiday) return holiday.serviceLevel === 'No Service' ? sum : sum + dailyHours[holiday.serviceLevel];
        const dayType = dayTypeOf(date);
        return sum + dailyHours[dayType === 'sunday' ? 'Sunday' : dayType === 'saturday' ? 'Saturday' : 'Weekday'];
    }, 0);
}

/**
 * Fills missing days from real, non-holiday days of the same month. Returns nothing unless
 * every gap can be filled, so a month is never left part estimated and part missing.
 */
function estimateMissingDays(
    service: MonthlyRidershipServiceKey,
    dates: readonly string[],
    valueFor: (date: string) => number | undefined,
    generatedDate: string,
): MonthlyRidershipEstimatedDay[] {
    const missing = dates.filter(date => valueFor(date) === undefined);
    if (missing.length === 0 || missing.length > MONTHLY_RIDERSHIP_MAX_ESTIMATED_DAYS) return [];
    if (missing.some(date => date >= generatedDate)) return [];

    const estimates: MonthlyRidershipEstimatedDay[] = [];
    for (const date of missing) {
        const holiday = holidayFor(date);
        const basis = estimateBasisFor(date);
        const pool = dates
            .filter(candidate => valueFor(candidate) !== undefined && !holidayFor(candidate) && dayTypeOf(candidate) === basis)
            .map(candidate => valueFor(candidate) ?? 0);
        if (pool.length < MIN_ESTIMATE_POOL_DAYS) return [];
        estimates.push({
            service,
            date,
            riders: Math.round(pool.reduce((sum, value) => sum + value, 0) / pool.length),
            basis,
            holiday: holiday?.name ?? null,
        });
    }
    return estimates;
}

export function resolveDailyMonth(
    service: MonthlyRidershipServiceKey,
    monthDates: readonly string[],
    valueFor: (date: string) => number | undefined,
    generatedDate: string,
): ResolvedMonth {
    const dates = expectedServiceDates(monthDates, valueFor);
    const observedDates = dates.filter(date => valueFor(date) !== undefined);
    const coverage = coverageForDates(dates, observedDates);
    const reportedTotal = observedDates.length === 0 ? null : observedDates.reduce((sum, date) => sum + (valueFor(date) ?? 0), 0);
    const estimatedDays = estimateMissingDays(service, dates, valueFor, generatedDate);
    if (estimatedDays.length === 0) {
        return { total: reportedTotal, complete: coverage.complete, coverage, estimatedDays };
    }
    return {
        total: estimatedDays.reduce((sum, day) => sum + day.riders, reportedTotal ?? 0),
        complete: true,
        coverage,
        estimatedDays,
    };
}

function resolveConventionalMonth(
    baseline: RidershipTrendBaselineV1,
    projection: RidershipTrendProjectionV1 | null | undefined,
    year: number,
    month: number,
    generatedDate: string,
): ResolvedMonth {
    const baselineTotal = baseline.monthlyTotals[monthKey(year, month)];
    if (typeof baselineTotal === 'number') {
        const dates = enumerateMonthDates(year, month);
        return { total: baselineTotal, complete: true, coverage: coverageForDates(dates, dates), estimatedDays: [] };
    }
    return resolveDailyMonth('conventional', enumerateMonthDates(year, month), date => projection?.dailyTotals[date]?.boardings, generatedDate);
}

function resolveOnDemandMonth(
    projection: TodRidershipProjectionV1 | null | undefined,
    year: number,
    month: number,
    generatedDate: string,
): ResolvedMonth {
    return resolveDailyMonth('onDemand', enumerateMonthDates(year, month), date => projection?.dailyTotals[date], generatedDate);
}

function resolveSpecializedMonth(
    months: Readonly<Record<string, SpecializedMonthlyRidership>> | null | undefined,
    year: number,
    month: number,
): ResolvedMonth & { priorYearPercent: number | null } {
    const entry = months?.[monthKey(year, month)];
    return entry
        ? { total: entry.reportedTrips, complete: true, coverage: null, estimatedDays: [], priorYearPercent: entry.priorYearPercent }
        : { total: null, complete: false, coverage: null, estimatedDays: [], priorYearPercent: null };
}

function ratioChange(current: number | null, priorYear: number | null): number | null {
    return current !== null && priorYear !== null && priorYear > 0 ? (current / priorYear) - 1 : null;
}

function comparison(current: number | null, priorYear: number | null, comparable: boolean): MonthlyRidershipComparison {
    return { current, priorYear, change: comparable ? ratioChange(current, priorYear) : null };
}

function isWeekday(date: string): boolean {
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    return day !== 0 && day !== 6;
}

function weekdayAverage(dates: readonly string[], valueFor: (date: string) => number | undefined): {
    average: number | null;
    observedDays: number;
    complete: boolean;
} {
    const weekdays = expectedServiceDates(dates, valueFor).filter(isWeekday);
    const observed = weekdays.filter(date => valueFor(date) !== undefined);
    return {
        average: observed.length === 0 ? null : observed.reduce((sum, date) => sum + (valueFor(date) ?? 0), 0) / observed.length,
        observedDays: observed.length,
        complete: weekdays.length > 0 && observed.length === weekdays.length,
    };
}

const DAY_TYPE_ORDER: MonthlyRidershipEstimateBasis[] = ['weekday', 'saturday', 'sunday'];

export function dayTypeAveragesFor(
    year: number,
    month: number,
    valueFor: (date: string) => number | undefined,
): MonthlyRidershipReportModel['dayTypeAverages'] {
    const yearDates = Array.from({ length: month }, (_, index) => enumerateMonthDates(year, index + 1)).flat()
        .filter(date => !holidayFor(date) && valueFor(date) !== undefined);
    const reportPrefix = `${monthKey(year, month)}-`;
    const average = (dates: string[]) => dates.reduce((sum, date) => sum + (valueFor(date) ?? 0), 0) / dates.length;
    const rows = DAY_TYPE_ORDER.flatMap((basis): MonthlyRidershipDayTypeAverage[] => {
        const yearOfType = yearDates.filter(date => dayTypeOf(date) === basis);
        const monthOfType = yearOfType.filter(date => date.startsWith(reportPrefix));
        if (monthOfType.length === 0) return [];
        const current = average(monthOfType);
        const yearAverage = average(yearOfType);
        if (yearAverage <= 0) return [];
        return [{
            basis,
            current,
            currentDays: monthOfType.length,
            yearAverage,
            yearDays: yearOfType.length,
            change: (current / yearAverage) - 1,
        }];
    });
    return { rows, firstMonth: rows.length === 0 ? null : yearDates[0].slice(0, 7) };
}

function positiveHours(value: number | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function sumKnown(values: Array<number | null>): number | null {
    const known = values.filter((value): value is number => value !== null);
    return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0);
}

export function getPreviousReportMonth(now: Date, timeZone = 'America/Toronto'): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
    }).formatToParts(now);
    const year = Number(parts.find(part => part.type === 'year')?.value);
    const month = Number(parts.find(part => part.type === 'month')?.value);
    if (!Number.isInteger(year) || !Number.isInteger(month)) {
        throw new Error('Could not resolve the report month.');
    }
    const previous = shiftMonth(year, month, -1);
    return monthKey(previous.year, previous.month);
}

export function buildMonthlyRidershipReportModel(input: {
    baseline: RidershipTrendBaselineV1;
    fixedProjection?: RidershipTrendProjectionV1 | null;
    todProjection?: TodRidershipProjectionV1 | null;
    priorYearFixedDailyTotals?: Readonly<Record<string, number>> | null;
    /** Daily STREETS boardings from before the projection cutover, for the day-type averages. */
    fixedDailyHistory?: Readonly<Record<string, number>> | null;
    specializedMonths?: Readonly<Record<string, SpecializedMonthlyRidership>> | null;
    /** Prior-year weekday averages that already include On Demand, by month. */
    combinedWeekdayHistory?: Readonly<Record<string, number>> | null;
    serviceHours?: Readonly<Record<string, MonthlyServiceHours>> | null;
    /** Scheduled hours per day by service. Entered official hours take priority. */
    scheduledDailyHours?: Partial<Record<MonthlyRidershipServiceKey, ScheduledDailyHours | null>> | null;
    reportMonth: string;
    generatedAt: string;
}): MonthlyRidershipReportModel {
    const { year, month } = parseMonthKey(input.reportMonth);
    const priorYear = year - 1;
    const generatedDate = input.generatedAt.slice(0, 10);
    const resolvers: Record<MonthlyRidershipServiceKey, (y: number, m: number) => ResolvedMonth> = {
        conventional: (y, m) => resolveConventionalMonth(input.baseline, input.fixedProjection, y, m, generatedDate),
        onDemand: (y, m) => resolveOnDemandMonth(input.todProjection, y, m, generatedDate),
        specialized: (y, m) => resolveSpecializedMonth(input.specializedMonths, y, m),
    };
    const trendMonths = Array.from({ length: MONTHLY_RIDERSHIP_TREND_MONTHS }, (_, index) => (
        shiftMonth(year, month, index - (MONTHLY_RIDERSHIP_TREND_MONTHS - 1))
    ));
    const reportDates = enumerateMonthDates(year, month);
    const priorYearDates = enumerateMonthDates(priorYear, month);
    const fixedDaily = (date: string): number | undefined => input.fixedProjection?.dailyTotals[date]?.boardings;
    const priorFixedDaily = (date: string): number | undefined => input.priorYearFixedDailyTotals?.[date] ?? fixedDaily(date);
    const todDaily = (date: string): number | undefined => input.todProjection?.dailyTotals[date];
    // Workbook months already combine On Demand with Conventional. Daily STREETS months do not.
    const combinedBasis = (y: number, m: number): boolean => typeof input.baseline.monthlyTotals[monthKey(y, m)] === 'number';
    const combinedMonthTotal = (y: number, m: number, allowOnDemandStartMonth = false): number | null => {
        const conventional = resolvers.conventional(y, m);
        if (combinedBasis(y, m)) return conventional.total;
        const onDemand = resolvers.onDemand(y, m);
        const onDemandUsable = onDemand.complete || (allowOnDemandStartMonth && monthKey(y, m) === ON_DEMAND_DAILY_START_MONTH);
        return conventional.complete && onDemandUsable && conventional.total !== null && onDemand.total !== null
            ? conventional.total + onDemand.total
            : null;
    };
    const monthMixedBasis = combinedBasis(priorYear, month) !== combinedBasis(year, month);
    const ytdMonthNumbers = Array.from({ length: month }, (_, index) => index + 1);
    const ytdBases = ytdMonthNumbers.flatMap(m => [combinedBasis(year, m), combinedBasis(priorYear, m)]);
    const ytdMixedBasis = ytdBases.includes(true) && ytdBases.includes(false);
    const estimatedDays: MonthlyRidershipEstimatedDay[] = [];
    let earlierThisYearDays = 0;
    let priorYearDays = 0;

    const services = MONTHLY_RIDERSHIP_SERVICE_KEYS.map((key): MonthlyRidershipServiceSummary => {
        const resolve = resolvers[key];
        const current = resolve(year, month);
        const prior = resolve(priorYear, month);
        let monthComparison = comparison(current.total, prior.total, current.complete && prior.complete);
        let changeFromSourceReport = false;
        if (key === 'specialized' && monthComparison.change === null && current.total !== null) {
            const percent = resolveSpecializedMonth(input.specializedMonths, year, month).priorYearPercent;
            if (percent !== null && percent > 0) {
                monthComparison = { current: current.total, priorYear: null, change: (percent / 100) - 1 };
                changeFromSourceReport = true;
            }
        }
        if (key === 'conventional' && monthMixedBasis) {
            monthComparison = { current: current.total, priorYear: null, change: null };
        }

        const ytdCurrent = ytdMonthNumbers.map(m => resolve(year, m));
        const ytdPrior = ytdMonthNumbers.map(m => resolve(priorYear, m));
        const ytdComplete = (months: ResolvedMonth[]) => months.every(m => m.complete && m.total !== null);
        const currentYtdComplete = ytdComplete(ytdCurrent);
        const priorYtdComplete = ytdComplete(ytdPrior);
        const yearToDate = key === 'conventional' && ytdMixedBasis
            ? { current: null, priorYear: null, change: null, estimated: false }
            : {
                ...comparison(
                    currentYtdComplete ? sumKnown(ytdCurrent.map(m => m.total)) : null,
                    priorYtdComplete ? sumKnown(ytdPrior.map(m => m.total)) : null,
                    true,
                ),
                estimated: currentYtdComplete && ytdCurrent.some(m => m.estimatedDays.length > 0),
            };
        estimatedDays.push(...current.estimatedDays);
        if (currentYtdComplete) {
            earlierThisYearDays += ytdCurrent.reduce((sum, m) => sum + m.estimatedDays.length, 0) - current.estimatedDays.length;
        }
        // Every prior-year month shown: the comparison month, or year to date when that is complete.
        priorYearDays += priorYtdComplete
            ? ytdPrior.reduce((sum, m) => sum + m.estimatedDays.length, 0)
            : prior.estimatedDays.length;

        const trend = trendMonths.map(({ year: y, month: m }) => {
            const resolved = resolve(y, m);
            return {
                month: monthKey(y, m),
                total: resolved.complete ? resolved.total : null,
                estimated: resolved.estimatedDays.length > 0,
            };
        });

        let weekday: MonthlyRidershipServiceSummary['weekdayAverage'] = {
            current: null, priorYear: null, change: null, supported: false, observedDays: 0,
        };
        if (key !== 'specialized') {
            const currentDaily = key === 'conventional' ? fixedDaily : todDaily;
            const priorDaily = key === 'conventional' ? priorFixedDaily : todDaily;
            const currentAverage = weekdayAverage(reportDates, currentDaily);
            const priorAverage = weekdayAverage(priorYearDates, priorDaily);
            weekday = {
                ...comparison(currentAverage.average, priorAverage.average, currentAverage.complete && priorAverage.complete),
                supported: true,
                observedDays: currentAverage.observedDays,
            };
        }

        const officialHours = positiveHours(input.serviceHours?.[input.reportMonth]?.[key]);
        const scheduledDaily = input.scheduledDailyHours?.[key];
        const scheduledHours = scheduledDaily
            ? positiveHours(calculateScheduledMonthHours(scheduledDaily, input.reportMonth))
            : null;
        const hoursNow = officialHours ?? scheduledHours;
        const hoursSource = officialHours !== null ? 'official' as const : scheduledHours !== null ? 'scheduled' as const : null;
        const hoursPrior = positiveHours(input.serviceHours?.[monthKey(priorYear, month)]?.[key]);
        const rphNow = hoursNow !== null && current.complete && current.total !== null ? current.total / hoursNow : null;
        const rphPrior = hoursPrior !== null && prior.complete && prior.total !== null && !(key === 'conventional' && monthMixedBasis)
            ? prior.total / hoursPrior
            : null;

        return {
            key,
            ...SERVICE_LABELS[key],
            month: {
                ...monthComparison,
                complete: current.complete,
                estimated: current.estimatedDays.length > 0,
                coverage: current.coverage,
                changeFromSourceReport,
            },
            yearToDate,
            trend,
            weekdayAverage: weekday,
            serviceHours: { current: hoursNow, priorYear: hoursPrior, currentSource: hoursSource },
            ridersPerServiceHour: comparison(rphNow, rphPrior, true),
        };
    });

    const reported = services.filter(service => service.month.current !== null);
    const combinedCurrent = monthMixedBasis ? combinedMonthTotal(year, month) : null;
    const combinedPrior = monthMixedBasis ? combinedMonthTotal(priorYear, month) : null;
    const useCombinedMonth = combinedCurrent !== null && combinedPrior !== null && combinedPrior > 0;
    const compared = services.filter(service => (
        service.month.change !== null && service.month.current !== null
        && !(useCombinedMonth && (service.key === 'conventional' || service.key === 'onDemand'))
    ));
    const comparedPriorTotal = sumKnown([
        ...(useCombinedMonth ? [combinedPrior] : []),
        ...compared.map(service => service.month.priorYear ?? (service.month.current ?? 0) / (1 + (service.month.change ?? 0))),
    ]);
    const comparedCurrentTotal = sumKnown([
        ...(useCombinedMonth ? [combinedCurrent] : []),
        ...compared.map(service => service.month.current),
    ]);
    const comparedKeys = services
        .filter(service => compared.includes(service) || (useCombinedMonth && (service.key === 'conventional' || service.key === 'onDemand')))
        .map(service => service.key);

    const sumCombinedYear = (y: number): number | null => {
        const totals = ytdMonthNumbers.map(m => combinedMonthTotal(y, m, true));
        return totals.includes(null) ? null : sumKnown(totals);
    };
    const combinedYtdCurrent = ytdMixedBasis ? sumCombinedYear(year) : null;
    const combinedYtdPrior = ytdMixedBasis ? sumCombinedYear(priorYear) : null;
    const useCombinedYtd = combinedYtdCurrent !== null && combinedYtdPrior !== null && combinedYtdPrior > 0;
    const combinedYtdEstimated = useCombinedYtd && ytdMonthNumbers.some(m => (
        resolvers.conventional(year, m).estimatedDays.length > 0 || resolvers.onDemand(year, m).estimatedDays.length > 0
    ));
    const ytdCoversOnDemandStart = ytdMonthNumbers.some(m => (
        monthKey(year, m) === ON_DEMAND_DAILY_START_MONTH || monthKey(priorYear, m) === ON_DEMAND_DAILY_START_MONTH
    ));
    const ytdCompared = services.filter(service => service.yearToDate.change !== null);
    const combinedWeekdayPrior = input.combinedWeekdayHistory?.[monthKey(priorYear, month)] ?? null;
    const conventionalWeekday = weekdayAverage(reportDates, fixedDaily);
    const onDemandWeekday = weekdayAverage(reportDates, todDaily);
    const trendEstimated = (y: number, m: number): boolean => (
        resolvers.conventional(y, m).estimatedDays.length > 0
        || (!combinedBasis(y, m) && resolvers.onDemand(y, m).estimatedDays.length > 0)
    );
    const onDemandStart = parseMonthKey(ON_DEMAND_DAILY_START_MONTH);
    const partialOnDemandOnTrend = trendMonths.some(({ year: y, month: m }) => (
        monthKey(y, m) === ON_DEMAND_DAILY_START_MONTH || monthKey(y - 1, m) === ON_DEMAND_DAILY_START_MONTH
    ))
        && combinedMonthTotal(onDemandStart.year, onDemandStart.month, true) !== null
        && !resolvers.onDemand(onDemandStart.year, onDemandStart.month).complete;

    const allHoursNow = reported.length > 0 && reported.every(service => service.serviceHours.current !== null && service.month.complete);
    // The prior-year rate must cover the same services as this year's, or the change compares different things.
    const allHoursPrior = reported.length > 0 && reported.every(service => (
        service.month.priorYear !== null && service.serviceHours.priorYear !== null
    ));
    const totalRphNow = allHoursNow
        ? (sumKnown(reported.map(s => s.month.current)) ?? 0) / (sumKnown(reported.map(s => s.serviceHours.current)) ?? 1)
        : null;
    const totalRphPrior = allHoursPrior
        ? (sumKnown(reported.map(s => s.month.priorYear)) ?? 0) / (sumKnown(reported.map(s => s.serviceHours.priorYear)) ?? 1)
        : null;

    const scheduledCoverage = services[0].month.coverage ?? coverageForDates(reportDates, []);
    const onDemandCoverage = services[1].month.coverage ?? coverageForDates(reportDates, []);

    return {
        schemaVersion: MONTHLY_RIDERSHIP_REPORT_SCHEMA_VERSION,
        reportMonth: input.reportMonth,
        reportYear: year,
        month,
        generatedAt: input.generatedAt,
        services,
        total: {
            current: sumKnown(reported.map(service => service.month.current)),
            priorYear: comparedPriorTotal === null ? null : Math.round(comparedPriorTotal),
            change: comparedCurrentTotal !== null && comparedPriorTotal !== null && comparedPriorTotal > 0
                ? (comparedCurrentTotal / comparedPriorTotal) - 1
                : null,
            estimated: reported.some(service => service.month.estimated),
            reportedServices: reported.map(service => service.key),
            comparedServices: comparedKeys,
            combinedPriorYear: useCombinedMonth,
        },
        totalYearToDate: {
            ...comparison(
                sumKnown([...(useCombinedYtd ? [combinedYtdCurrent] : []), ...ytdCompared.map(service => service.yearToDate.current)]),
                sumKnown([...(useCombinedYtd ? [combinedYtdPrior] : []), ...ytdCompared.map(service => service.yearToDate.priorYear)]),
                useCombinedYtd || ytdCompared.length > 0,
            ),
            estimated: combinedYtdEstimated || ytdCompared.some(service => service.yearToDate.estimated),
            comparedServices: services
                .filter(service => ytdCompared.includes(service) || (useCombinedYtd && (service.key === 'conventional' || service.key === 'onDemand')))
                .map(service => service.key),
            combinedPriorYear: useCombinedYtd,
            withheldForBasis: ytdMixedBasis && !useCombinedYtd,
            onDemandPartialMonth: useCombinedYtd && ytdCoversOnDemandStart ? ON_DEMAND_DAILY_START_MONTH : null,
        },
        combinedWeekdayAverage: monthMixedBasis && combinedWeekdayPrior !== null && conventionalWeekday.average !== null && onDemandWeekday.average !== null
            ? comparison(
                conventionalWeekday.average + onDemandWeekday.average,
                combinedWeekdayPrior,
                conventionalWeekday.complete && onDemandWeekday.complete,
            )
            : null,
        totalRidersPerServiceHour: comparison(totalRphNow, totalRphPrior, true),
        estimates: { days: estimatedDays, earlierThisYearDays, priorYearDays },
        noServiceDays: reportDates
            .filter(date => isNoServiceHoliday(date) && fixedDaily(date) === undefined && todDaily(date) === undefined)
            .map(date => ({ date, name: holidayFor(date)?.name ?? '' })),
        coverage: {
            scheduledRoutes: scheduledCoverage,
            onDemand: onDemandCoverage,
            complete: scheduledCoverage.complete && onDemandCoverage.complete,
        },
        dayMix: {
            current: dayMixFor(reportDates),
            priorYear: dayMixFor(priorYearDates),
        },
        dayTypeAverages: dayTypeAveragesFor(year, month, date => fixedDaily(date) ?? input.fixedDailyHistory?.[date]),
        trend: {
            months: trendMonths.map(({ year: y, month: m }) => monthKey(y, m)),
            current: trendMonths.map(({ year: y, month: m }) => combinedMonthTotal(y, m, true)),
            priorYear: trendMonths.map(({ year: y, month: m }) => combinedMonthTotal(y - 1, m, true)),
            estimatedMonths: [...new Set(trendMonths.flatMap(({ year: y, month: m }) => [
                ...(trendEstimated(y - 1, m) ? [monthKey(y - 1, m)] : []),
                ...(trendEstimated(y, m) ? [monthKey(y, m)] : []),
            ]))],
            partialOnDemandMonth: partialOnDemandOnTrend ? ON_DEMAND_DAILY_START_MONTH : null,
        },
    };
}
