// Template 1 of the monthly ridership email (scheduled bus and On Demand only).
// Kept so the scheduled send can stay on the original email until template 2 is switched on.
import {
    dayTypeAveragesFor,
    ON_DEMAND_DAILY_START_MONTH,
    resolveDailyMonth,
    type MonthlyRidershipEstimatedDay,
    type SpecializedMonthlyRidership,
} from './monthlyReport';
import type { TodRidershipProjectionV1 } from './tod';
import type {
    RidershipTrendBaselineV1,
    RidershipTrendProjectionV1,
    RidershipTrendSource,
} from './types';

export const MONTHLY_RIDERSHIP_REPORT_SCHEMA_VERSION = 1 as const;

export type MonthlyRidershipDayType = 'weekday' | 'saturday' | 'sunday';

export interface MonthlyRidershipSourceCoverage {
    observedDays: number;
    expectedDays: number;
    missingDates: string[];
    firstServiceDate: string | null;
    latestServiceDate: string | null;
    complete: boolean;
}

export type { MonthlyRidershipEstimatedDay };

export interface MonthlyRidershipSourceMetric {
    /** Reported riders plus any estimated days. */
    total: number | null;
    /** True when every expected day is reported or estimated. */
    complete: boolean;
    /** Real reports only. */
    coverage: MonthlyRidershipSourceCoverage;
    estimatedDays: MonthlyRidershipEstimatedDay[];
}

/** Scheduled bus riders per day of this type, compared with this year's average for the same type. */
export interface MonthlyRidershipDayTypeMetric {
    average: number | null;
    observedDays: number;
    yearAverage: number | null;
    yearDays: number;
    change: number | null;
}

export interface MonthlyRidershipYearToDateMetric {
    total: number | null;
    complete: boolean;
    estimated: boolean;
    /** Estimated days in this year's months before the report month. */
    earlierEstimatedDays: number;
    priorYearTotal: number | null;
    yearOverYearChange: number | null;
}

export interface MonthlyRidershipAnnualProjection {
    total: number | null;
    priorYearTotal: number | null;
    yearOverYearChange: number | null;
}

export interface MonthlyRidershipChartPoint {
    month: number;
    cumulativeTotal: number | null;
    partial: boolean;
}

export interface MonthlyRidershipChartSeries {
    year: number;
    source: RidershipTrendSource;
    points: MonthlyRidershipChartPoint[];
}

export interface MonthlyRidershipSpecializedPeriod {
    total: number | null;
    priorYearTotal: number | null;
    yearOverYearChange: number | null;
}

export interface MonthlyRidershipReportModel {
    schemaVersion: typeof MONTHLY_RIDERSHIP_REPORT_SCHEMA_VERSION;
    reportMonth: string;
    reportYear: number;
    month: number;
    generatedAt: string;
    scheduledRoutes: MonthlyRidershipSourceMetric;
    onDemand: MonthlyRidershipSourceMetric;
    allTransit: {
        total: number | null;
        complete: boolean;
        estimated: boolean;
        completeDates: string[];
    };
    /** Missing days filled with the same-month average of the matching day type. */
    estimatedDays: MonthlyRidershipEstimatedDay[];
    dayTypes: Record<MonthlyRidershipDayType, MonthlyRidershipDayTypeMetric>;
    /** First month in the year average behind `dayTypes`. */
    dayTypeYearAverageFirstMonth: string | null;
    priorYearScheduledTotal: number | null;
    priorYearShare: number | null;
    yearToDateScheduledRoutes: MonthlyRidershipYearToDateMetric;
    projectedAnnualScheduledRoutes: MonthlyRidershipAnnualProjection;
    /** Specialized Transit, shown on its own. Never part of any other total in this report. */
    specialized: {
        month: MonthlyRidershipSpecializedPeriod;
        yearToDate: MonthlyRidershipSpecializedPeriod;
    };
    chart: {
        months: number[];
        series: MonthlyRidershipChartSeries[];
    };
}

interface ResolvedMonth {
    total: number | null;
    complete: boolean;
    coverage: MonthlyRidershipSourceCoverage;
    estimatedDays: MonthlyRidershipEstimatedDay[];
    source: RidershipTrendSource;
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

function completeWorkbookCoverage(year: number, month: number): MonthlyRidershipSourceCoverage {
    const dates = enumerateMonthDates(year, month);
    return coverageForDates(dates, dates);
}

function resolveScheduledMonth(
    baseline: RidershipTrendBaselineV1,
    projection: RidershipTrendProjectionV1 | null | undefined,
    year: number,
    month: number,
    generatedDate: string,
): ResolvedMonth {
    const key = monthKey(year, month);
    const baselineTotal = baseline.monthlyTotals[key];
    if (typeof baselineTotal === 'number') {
        return {
            total: baselineTotal,
            complete: true,
            coverage: completeWorkbookCoverage(year, month),
            estimatedDays: [],
            source: 'workbook',
        };
    }

    const dates = enumerateMonthDates(year, month);
    const resolved = resolveDailyMonth('conventional', dates, date => projection?.dailyTotals[date]?.boardings, generatedDate);
    return {
        total: resolved.total,
        complete: resolved.complete,
        coverage: resolved.coverage ?? coverageForDates(dates, []),
        estimatedDays: resolved.estimatedDays,
        source: 'live',
    };
}

function resolveTodMonth(
    projection: TodRidershipProjectionV1 | null | undefined,
    year: number,
    month: number,
    generatedDate: string,
): MonthlyRidershipSourceMetric {
    const dates = enumerateMonthDates(year, month);
    const resolved = resolveDailyMonth('onDemand', dates, date => projection?.dailyTotals[date], generatedDate);
    return {
        total: resolved.total,
        complete: resolved.complete,
        coverage: resolved.coverage ?? coverageForDates(dates, []),
        estimatedDays: resolved.estimatedDays,
    };
}

/**
 * Scheduled bus plus On Demand. Workbook months already combine the two, so live months must
 * add On Demand to be comparable. The first On Demand month is accepted as partial.
 */
function resolveCombinedMonth(
    baseline: RidershipTrendBaselineV1,
    projection: RidershipTrendProjectionV1 | null | undefined,
    todProjection: TodRidershipProjectionV1 | null | undefined,
    year: number,
    month: number,
    generatedDate: string,
): ResolvedMonth {
    const scheduled = resolveScheduledMonth(baseline, projection, year, month, generatedDate);
    if (scheduled.source === 'workbook' || scheduled.total === null) return scheduled;
    const onDemand = resolveTodMonth(todProjection, year, month, generatedDate);
    const onDemandUsable = onDemand.total !== null
        && (onDemand.complete || monthKey(year, month) === ON_DEMAND_DAILY_START_MONTH);
    return {
        ...scheduled,
        total: scheduled.total + (onDemand.total ?? 0),
        complete: scheduled.complete && onDemandUsable,
        estimatedDays: [...scheduled.estimatedDays, ...onDemand.estimatedDays],
    };
}

function completeReportDates(
    fixedProjection: RidershipTrendProjectionV1 | null | undefined,
    todProjection: TodRidershipProjectionV1 | null | undefined,
    dates: readonly string[],
): string[] {
    return dates.filter(date => (
        fixedProjection?.dailyTotals[date] !== undefined
        && todProjection?.dailyTotals[date] !== undefined
    ));
}

function buildDayTypeMetrics(
    year: number,
    month: number,
    valueFor: (date: string) => number | undefined,
): { dayTypes: Record<MonthlyRidershipDayType, MonthlyRidershipDayTypeMetric>; firstMonth: string | null } {
    const averages = dayTypeAveragesFor(year, month, valueFor);
    const metric = (dayType: MonthlyRidershipDayType): MonthlyRidershipDayTypeMetric => {
        const row = averages.rows.find(candidate => candidate.basis === dayType);
        return row
            ? { average: row.current, observedDays: row.currentDays, yearAverage: row.yearAverage, yearDays: row.yearDays, change: row.change }
            : { average: null, observedDays: 0, yearAverage: null, yearDays: 0, change: null };
    };
    return {
        dayTypes: { weekday: metric('weekday'), saturday: metric('saturday'), sunday: metric('sunday') },
        firstMonth: averages.firstMonth,
    };
}

function resolveCombinedPeriod(
    baseline: RidershipTrendBaselineV1,
    projection: RidershipTrendProjectionV1 | null | undefined,
    todProjection: TodRidershipProjectionV1 | null | undefined,
    year: number,
    finalMonth: number,
    generatedDate: string,
): { total: number | null; complete: boolean; estimatedDays: MonthlyRidershipEstimatedDay[] } {
    const months = Array.from({ length: finalMonth }, (_, index) => index + 1)
        .map(month => resolveCombinedMonth(baseline, projection, todProjection, year, month, generatedDate));
    const available = months.filter(month => month.total !== null);
    return {
        total: available.length === 0
            ? null
            : available.reduce((sum, month) => sum + (month.total ?? 0), 0),
        complete: months.length > 0 && months.every(month => month.complete && month.total !== null),
        estimatedDays: months.flatMap(month => month.estimatedDays),
    };
}

function mergeSource(current: RidershipTrendSource, next: RidershipTrendSource): RidershipTrendSource {
    if (current === next) return current;
    return 'mixed';
}

function buildChartSeries(
    baseline: RidershipTrendBaselineV1,
    projection: RidershipTrendProjectionV1 | null | undefined,
    todProjection: TodRidershipProjectionV1 | null | undefined,
    reportYear: number,
    reportMonth: number,
    generatedDate: string,
): { months: number[]; series: MonthlyRidershipChartSeries[] } {
    // Earlier years run to December so the chart shows where each one ended.
    const months = Array.from({ length: 12 }, (_, index) => index + 1);
    const years = Array.from({ length: 5 }, (_, index) => reportYear - 4 + index);

    return {
        months,
        series: years.map(year => {
            let cumulativeTotal = 0;
            let hasGap = false;
            let source: RidershipTrendSource | null = null;
            const pointsByMonth = new Map<number, MonthlyRidershipChartPoint>();

            const finalMonth = year === reportYear ? reportMonth : 12;
            for (let month = 1; month <= finalMonth; month += 1) {
                const resolved = resolveCombinedMonth(baseline, projection, todProjection, year, month, generatedDate);
                source = source === null ? resolved.source : mergeSource(source, resolved.source);
                if (resolved.total === null || hasGap) {
                    hasGap = true;
                    pointsByMonth.set(month, { month, cumulativeTotal: null, partial: true });
                    continue;
                }
                cumulativeTotal += resolved.total;
                pointsByMonth.set(month, {
                    month,
                    cumulativeTotal,
                    partial: !resolved.complete,
                });
            }

            return {
                year,
                source: source ?? 'workbook',
                points: months.map(month => pointsByMonth.get(month) ?? {
                    month,
                    cumulativeTotal: null,
                    partial: true,
                }),
            };
        }),
    };
}

function buildSpecialized(
    months: Readonly<Record<string, SpecializedMonthlyRidership>> | null | undefined,
    year: number,
    month: number,
): MonthlyRidershipReportModel['specialized'] {
    const period = (total: number | null, priorYearTotal: number | null): MonthlyRidershipSpecializedPeriod => ({
        total,
        priorYearTotal,
        yearOverYearChange: total !== null && priorYearTotal !== null && priorYearTotal > 0 ? (total / priorYearTotal) - 1 : null,
    });
    const monthTotal = (y: number, m: number): number | null => months?.[monthKey(y, m)]?.reportedTrips ?? null;
    // A year to date is shown only when every month has a report.
    const yearToDate = (y: number): number | null => Array.from({ length: month }, (_, index) => monthTotal(y, index + 1))
        .reduce<number | null>((sum, value) => (sum === null || value === null ? null : sum + value), 0);
    const current = period(monthTotal(year, month), monthTotal(year - 1, month));
    const percent = months?.[monthKey(year, month)]?.priorYearPercent ?? null;
    return {
        // Without last year's count, use the percentage printed on the source report.
        month: current.yearOverYearChange === null && current.total !== null && percent !== null && percent > 0
            ? { ...current, yearOverYearChange: (percent / 100) - 1 }
            : current,
        yearToDate: period(yearToDate(year), yearToDate(year - 1)),
    };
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
    const previous = new Date(Date.UTC(year, month - 2, 1));
    return monthKey(previous.getUTCFullYear(), previous.getUTCMonth() + 1);
}

export function buildMonthlyRidershipReportModel(input: {
    baseline: RidershipTrendBaselineV1;
    fixedProjection?: RidershipTrendProjectionV1 | null;
    todProjection?: TodRidershipProjectionV1 | null;
    /** Daily STREETS boardings from before the projection cutover, for the day-type averages. */
    fixedDailyHistory?: Readonly<Record<string, number>> | null;
    specializedMonths?: Readonly<Record<string, SpecializedMonthlyRidership>> | null;
    reportMonth: string;
    generatedAt: string;
}): MonthlyRidershipReportModel {
    const { year, month } = parseMonthKey(input.reportMonth);
    const generatedDate = input.generatedAt.slice(0, 10);
    const expectedDates = enumerateMonthDates(year, month);
    const scheduledRoutes = resolveScheduledMonth(input.baseline, input.fixedProjection, year, month, generatedDate);
    const onDemand = resolveTodMonth(input.todProjection, year, month, generatedDate);
    const allTransitComplete = scheduledRoutes.complete && onDemand.complete;
    const estimatedDays = [...scheduledRoutes.estimatedDays, ...onDemand.estimatedDays];
    const { dayTypes, firstMonth } = buildDayTypeMetrics(
        year,
        month,
        date => input.fixedProjection?.dailyTotals[date]?.boardings ?? input.fixedDailyHistory?.[date],
    );
    const allTransitTotal = scheduledRoutes.total === null && onDemand.total === null
        ? null
        : (scheduledRoutes.total ?? 0) + (onDemand.total ?? 0);
    const priorYearScheduled = resolveCombinedMonth(input.baseline, input.fixedProjection, input.todProjection, year - 1, month, generatedDate);
    const priorYearShare = allTransitComplete
        && priorYearScheduled.complete
        && allTransitTotal !== null
        && priorYearScheduled.total !== null
        && priorYearScheduled.total > 0
        ? allTransitTotal / priorYearScheduled.total
        : null;
    const yearToDateScheduled = resolveCombinedPeriod(input.baseline, input.fixedProjection, input.todProjection, year, month, generatedDate);
    const priorYearToDateScheduled = resolveCombinedPeriod(input.baseline, input.fixedProjection, input.todProjection, year - 1, month, generatedDate);
    const priorYearAnnualScheduled = resolveCombinedPeriod(input.baseline, input.fixedProjection, input.todProjection, year - 1, 12, generatedDate);
    const yearToDateShare = yearToDateScheduled.complete
        && priorYearToDateScheduled.complete
        && yearToDateScheduled.total !== null
        && priorYearToDateScheduled.total !== null
        && priorYearToDateScheduled.total > 0
        ? yearToDateScheduled.total / priorYearToDateScheduled.total
        : null;
    const projectedAnnualTotal = yearToDateShare !== null
        && priorYearAnnualScheduled.complete
        && priorYearAnnualScheduled.total !== null
        ? yearToDateShare * priorYearAnnualScheduled.total
        : null;

    return {
        schemaVersion: MONTHLY_RIDERSHIP_REPORT_SCHEMA_VERSION,
        reportMonth: input.reportMonth,
        reportYear: year,
        month,
        generatedAt: input.generatedAt,
        scheduledRoutes: {
            total: scheduledRoutes.total,
            complete: scheduledRoutes.complete,
            coverage: scheduledRoutes.coverage,
            estimatedDays: scheduledRoutes.estimatedDays,
        },
        onDemand,
        allTransit: {
            total: allTransitTotal,
            complete: allTransitComplete,
            estimated: estimatedDays.length > 0,
            completeDates: completeReportDates(input.fixedProjection, input.todProjection, expectedDates),
        },
        estimatedDays,
        dayTypes,
        dayTypeYearAverageFirstMonth: firstMonth,
        priorYearScheduledTotal: priorYearScheduled.total,
        priorYearShare,
        yearToDateScheduledRoutes: {
            total: yearToDateScheduled.total,
            complete: yearToDateScheduled.complete,
            estimated: yearToDateScheduled.estimatedDays.length > 0,
            earlierEstimatedDays: yearToDateScheduled.estimatedDays.length - estimatedDays.length,
            priorYearTotal: priorYearToDateScheduled.total,
            yearOverYearChange: yearToDateShare === null ? null : yearToDateShare - 1,
        },
        projectedAnnualScheduledRoutes: {
            total: projectedAnnualTotal,
            priorYearTotal: priorYearAnnualScheduled.total,
            yearOverYearChange: projectedAnnualTotal !== null
                && priorYearAnnualScheduled.total !== null
                && priorYearAnnualScheduled.total > 0
                ? (projectedAnnualTotal / priorYearAnnualScheduled.total) - 1
                : null,
        },
        specialized: buildSpecialized(input.specializedMonths, year, month),
        chart: buildChartSeries(input.baseline, input.fixedProjection, input.todProjection, year, month, generatedDate),
    };
}
