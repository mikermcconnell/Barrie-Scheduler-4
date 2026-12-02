import { describe, expect, it } from 'vitest';
import { RIDERSHIP_TREND_BASELINE } from '../utils/ridership-trends/baseline';
import {
  buildMonthlyRidershipReportModel,
  getPreviousReportMonth,
} from '../utils/ridership-trends/monthlyReportV1';
import type { TodRidershipProjectionV1 } from '../utils/ridership-trends/tod';
import type { RidershipTrendProjectionV1 } from '../utils/ridership-trends/types';

const GENERATED_AT = '2026-09-01T14:00:00.000Z';

function augustDates(): string[] {
  return Array.from({ length: 31 }, (_, index) => `2026-08-${String(index + 1).padStart(2, '0')}`);
}

function julyHistory(): Record<string, number> {
  return Object.fromEntries(Array.from({ length: 31 }, (_, index) => [`2026-07-${String(index + 1).padStart(2, '0')}`, 2_000]));
}

function fixedProjection(excludedDates: string[] = []): RidershipTrendProjectionV1 {
  const excluded = new Set(excludedDates);
  return {
    schemaVersion: 1,
    metric: 'fixed_route_boardings',
    cutoverDate: '2026-08-01',
    baselineHash: RIDERSHIP_TREND_BASELINE.source.sha256,
    dailyTotals: Object.fromEntries(augustDates()
      .filter(date => !excluded.has(date))
      .map(date => [date, { boardings: 1_000, performanceSchemaVersion: 14 }])),
    latestServiceDate: '2026-08-31',
    updatedAt: GENERATED_AT,
  };
}

function todProjection(excludedDates: string[] = []): TodRidershipProjectionV1 {
  const excluded = new Set(excludedDates);
  return {
    schemaVersion: 1,
    metric: 'tod_completed_trips',
    dailyTotals: Object.fromEntries(augustDates()
      .filter(date => !excluded.has(date))
      .map(date => [date, 10])),
    latestServiceDate: '2026-08-31',
    updatedAt: GENERATED_AT,
  };
}

describe('monthly ridership report model', () => {
  it('combines complete scheduled-route and On Demand evidence without double-counting trips', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: fixedProjection(),
      todProjection: todProjection(),
      fixedDailyHistory: julyHistory(),
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(model.scheduledRoutes.total).toBe(31_000);
    expect(model.onDemand.total).toBe(310);
    expect(model.allTransit).toEqual({
      total: 31_310,
      complete: true,
      estimated: false,
      completeDates: augustDates(),
    });
    expect(model.priorYearScheduledTotal).toBe(269_090);
    expect(model.priorYearShare).toBeCloseTo(31_310 / 269_090);
    // Canada Day and Civic Holiday are left out: July has 22 weekdays and August has 20.
    const weekdayYearAverage = ((22 * 2_000) + (20 * 1_000)) / 42;
    expect(model.dayTypes.weekday).toMatchObject({ average: 1_000, observedDays: 20, yearDays: 42 });
    expect(model.dayTypes.weekday.yearAverage).toBeCloseTo(weekdayYearAverage);
    expect(model.dayTypes.weekday.change).toBeCloseTo((1_000 / weekdayYearAverage) - 1);
    expect(model.dayTypes.saturday).toMatchObject({ average: 1_000, observedDays: 5 });
    expect(model.dayTypes.sunday).toMatchObject({ average: 1_000, observedDays: 5 });
    expect(model.dayTypeYearAverageFirstMonth).toBe('2026-07');
    expect(model.yearToDateScheduledRoutes).toMatchObject({
      total: 1_663_443,
      complete: true,
      priorYearTotal: 2_348_346,
    });
    expect(model.projectedAnnualScheduledRoutes.total).toBeCloseTo(
      (1_663_443 / 2_348_346) * 3_362_338,
    );
  });

  it('estimates a few missing days and keeps the prior-year comparison', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: fixedProjection(['2026-08-10']),
      todProjection: todProjection(['2026-08-11']),
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(model.estimatedDays).toEqual([
      { service: 'conventional', date: '2026-08-10', riders: 1_000, basis: 'weekday', holiday: null },
      { service: 'onDemand', date: '2026-08-11', riders: 10, basis: 'weekday', holiday: null },
    ]);
    expect(model.allTransit).toMatchObject({ total: 31_310, complete: true, estimated: true });
    expect(model.scheduledRoutes.coverage).toMatchObject({ observedDays: 30, missingDates: ['2026-08-10'], complete: false });
    expect(model.priorYearShare).toBeCloseTo(31_310 / 269_090);
    expect(model.yearToDateScheduledRoutes).toMatchObject({ total: 1_663_443, complete: true, estimated: true, earlierEstimatedDays: 0 });
    expect(model.dayTypes.weekday.observedDays).toBe(19);
  });

  it('keeps partial totals and suppresses comparison when too many days are missing', () => {
    const missing = ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13'];
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: fixedProjection(missing),
      todProjection: todProjection(),
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(model.estimatedDays).toEqual([]);
    expect(model.scheduledRoutes.total).toBe(27_000);
    expect(model.allTransit).toMatchObject({ total: 27_310, complete: false, estimated: false });
    expect(model.scheduledRoutes.coverage.missingDates).toEqual(missing);
    expect(model.priorYearShare).toBeNull();
    expect(model.projectedAnnualScheduledRoutes.total).toBeNull();
    expect(model.chart.series.at(-1)?.points[7].partial).toBe(true);
  });

  it('uses the supplied monthly history for a comparable five-year cumulative chart', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: fixedProjection(),
      todProjection: todProjection(),
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(model.chart.months).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(model.chart.series.map(series => series.year)).toEqual([2022, 2023, 2024, 2025, 2026]);
    expect(model.chart.series.find(series => series.year === 2025)?.points[7].cumulativeTotal).toBe(2_348_346);
    expect(model.chart.series.find(series => series.year === 2025)?.points[11].cumulativeTotal).toBe(3_362_338);
    expect(model.chart.series.find(series => series.year === 2026)?.points[8].cumulativeTotal).toBeNull();
    expect(model.chart.series.find(series => series.year === 2026)?.points[7]).toEqual({
      month: 8,
      cumulativeTotal: 1_663_443,
      partial: false,
    });
  });

  it('reports Specialized on its own without changing any other total', () => {
    const base = {
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: fixedProjection(),
      todProjection: todProjection(),
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    };
    const months = Object.fromEntries([2025, 2026].flatMap(year => Array.from({ length: 8 }, (_, index) => [
      `${year}-0${index + 1}`, { reportedTrips: year === 2026 ? 3_300 : 3_000, priorYearPercent: null as number | null },
    ])));
    const { specialized, ...rest } = buildMonthlyRidershipReportModel({ ...base, specializedMonths: months });
    const { specialized: none, ...without } = buildMonthlyRidershipReportModel(base);

    expect(rest).toEqual(without);
    expect(specialized.month).toMatchObject({ total: 3_300, priorYearTotal: 3_000 });
    expect(specialized.month.yearOverYearChange).toBeCloseTo(0.1);
    expect(specialized.yearToDate).toMatchObject({ total: 26_400, priorYearTotal: 24_000 });
    expect(none.month.total).toBeNull();

    const { '2026-03': _gap, ...withGap } = months;
    expect(buildMonthlyRidershipReportModel({ ...base, specializedMonths: withGap }).specialized.yearToDate.total).toBeNull();
    const sourceOnly = { '2026-08': { reportedTrips: 3_300, priorYearPercent: 96 } };
    expect(buildMonthlyRidershipReportModel({ ...base, specializedMonths: sourceOnly }).specialized.month.yearOverYearChange).toBeCloseTo(-0.04);
  });

  it('uses a single January chart point and resolves the previous Toronto month across year boundaries', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      reportMonth: '2026-01',
      generatedAt: GENERATED_AT,
    });

    expect(model.chart.series.at(-1)?.points[1].cumulativeTotal).toBeNull();
    expect(getPreviousReportMonth(new Date('2027-01-01T15:00:00.000Z'))).toBe('2026-12');
    expect(getPreviousReportMonth(new Date('2027-01-01T02:00:00.000Z'))).toBe('2026-11');
  });

  it('does not convert a completely unavailable source into zero', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: fixedProjection(),
      todProjection: null,
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(model.onDemand.total).toBeNull();
    expect(model.allTransit.total).toBe(31_000);
    expect(model.allTransit.complete).toBe(false);
    expect(model.yearToDateScheduledRoutes).toMatchObject({ complete: false, yearOverYearChange: null });
    expect(model.priorYearShare).toBeNull();
  });
});
