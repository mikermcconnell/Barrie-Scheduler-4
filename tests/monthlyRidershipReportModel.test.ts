import { describe, expect, it } from 'vitest';
import { RIDERSHIP_TREND_BASELINE } from '../utils/ridership-trends/baseline';
import {
  buildMonthlyRidershipReportModel,
  calculateScheduledMonthHours,
  ON_DEMAND_SCHEDULED_DAILY_HOURS,
  getPreviousReportMonth,
  type MonthlyRidershipReportModel,
  type MonthlyRidershipServiceKey,
} from '../utils/ridership-trends/monthlyReport';
import { COMBINED_WEEKDAY_AVERAGE_HISTORY, withSpecializedPdfHistory } from '../utils/ridership-trends/monthlyReportHistory';
import type { TodRidershipProjectionV1 } from '../utils/ridership-trends/tod';
import type { RidershipTrendProjectionV1 } from '../utils/ridership-trends/types';

const GENERATED_AT = '2026-09-01T14:00:00.000Z';
const BASELINE = RIDERSHIP_TREND_BASELINE.monthlyTotals;

function augustDates(year = 2026): string[] {
  return Array.from({ length: 31 }, (_, index) => `${year}-08-${String(index + 1).padStart(2, '0')}`);
}

function isWeekend(date: string): boolean {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

function priorYearFixedDailyTotals(): Record<string, number> {
  return Object.fromEntries(augustDates(2025).map(date => [date, isWeekend(date) ? 600 : 1_200]));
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

function service(model: MonthlyRidershipReportModel, key: MonthlyRidershipServiceKey) {
  const found = model.services.find(entry => entry.key === key);
  if (!found) throw new Error(`Missing ${key}`);
  return found;
}

function completeModel(extra: Partial<Parameters<typeof buildMonthlyRidershipReportModel>[0]> = {}) {
  return buildMonthlyRidershipReportModel({
    baseline: RIDERSHIP_TREND_BASELINE,
    fixedProjection: fixedProjection(),
    todProjection: todProjection(),
    priorYearFixedDailyTotals: priorYearFixedDailyTotals(),
    reportMonth: '2026-08',
    generatedAt: GENERATED_AT,
    ...extra,
  });
}

describe('monthly ridership report model', () => {
  it('compares Conventional and On Demand together with a workbook month that combined them', () => {
    const model = completeModel();
    const conventional = service(model, 'conventional');
    const onDemand = service(model, 'onDemand');

    expect(model.services.map(entry => entry.key)).toEqual(['conventional', 'onDemand', 'specialized']);
    expect(conventional.month.current).toBe(31_000);
    expect(conventional.month.priorYear).toBeNull();
    expect(conventional.month.change).toBeNull();
    expect(onDemand.month.current).toBe(310);
    expect(onDemand.month.change).toBeNull();
    expect(service(model, 'specialized').month.current).toBeNull();

    expect(model.total.current).toBe(31_310);
    expect(model.total.reportedServices).toEqual(['conventional', 'onDemand']);
    expect(model.total.comparedServices).toEqual(['conventional', 'onDemand']);
    expect(model.total.combinedPriorYear).toBe(true);
    expect(model.total.priorYear).toBe(BASELINE['2025-08']);
    expect(model.total.change).toBeCloseTo((31_310 / BASELINE['2025-08']) - 1, 10);
    expect(model.coverage.complete).toBe(true);
  });

  it('uses a stored prior-year Specialized month, or else the percentage printed on the source report', () => {
    const withPriorMonth = completeModel({
      specializedMonths: {
        '2026-08': { reportedTrips: 7_350, priorYearPercent: 97 },
        '2025-08': { reportedTrips: 7_000, priorYearPercent: null },
      },
    });
    expect(service(withPriorMonth, 'specialized').month).toMatchObject({
      current: 7_350,
      priorYear: 7_000,
      changeFromSourceReport: false,
    });
    expect(service(withPriorMonth, 'specialized').month.change).toBeCloseTo(0.05, 10);

    const fromReport = completeModel({ specializedMonths: { '2026-08': { reportedTrips: 7_350, priorYearPercent: 95 } } });
    const specialized = service(fromReport, 'specialized');
    expect(specialized.month.priorYear).toBeNull();
    expect(specialized.month.change).toBeCloseTo(-0.05, 10);
    expect(specialized.month.changeFromSourceReport).toBe(true);
    expect(fromReport.total.comparedServices).toEqual(['conventional', 'onDemand', 'specialized']);
    // Prior Specialized riders are derived from the printed percentage for the grand-total change.
    expect(fromReport.total.priorYear).toBe(Math.round(BASELINE['2025-08'] + (7_350 / 0.95)));
  });

  it('keeps partial totals visible but withholds comparisons when a month has too many missing days to estimate', () => {
    const missing = ['2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14'];
    const model = completeModel({ fixedProjection: fixedProjection(missing) });
    const conventional = service(model, 'conventional');

    expect(conventional.month.current).toBe(27_000);
    expect(conventional.month.complete).toBe(false);
    expect(conventional.month.estimated).toBe(false);
    expect(conventional.month.change).toBeNull();
    expect(conventional.weekdayAverage.change).toBeNull();
    expect(model.coverage.scheduledRoutes.missingDates).toEqual(missing);
    expect(model.coverage.complete).toBe(false);
    expect(model.estimates.days).toEqual([]);
    expect(model.total.current).toBe(27_310);
    expect(model.total.change).toBeNull();
  });

  describe('estimated days', () => {
    // 2026 weekdays carry 1,000, Saturdays 600 and Sundays 300, so the basis used is visible in the result.
    function dayTypeProjection(dates: string[]): RidershipTrendProjectionV1 {
      return {
        ...fixedProjection(),
        dailyTotals: Object.fromEntries(dates.map(date => {
          const day = new Date(`${date}T12:00:00Z`).getUTCDay();
          return [date, { boardings: day === 0 ? 300 : day === 6 ? 600 : 1_000, performanceSchemaVersion: 14 }];
        })),
      };
    }
    const without = (...excluded: string[]) => augustDates().filter(date => !excluded.includes(date));

    it('fills a missing normal day from the same day type and marks every figure built on it', () => {
      const reported = without('2026-08-14');
      const reportedTotal = reported.reduce((sum, date) => {
        const value = dayTypeProjection(reported).dailyTotals[date]?.boardings ?? 0;
        return sum + value;
      }, 0);
      const model = completeModel({ fixedProjection: dayTypeProjection(reported) });
      const conventional = service(model, 'conventional');

      expect(model.estimates.days).toEqual([{
        service: 'conventional', date: '2026-08-14', riders: 1_000, basis: 'weekday', holiday: null,
      }]);
      expect(conventional.month).toMatchObject({ current: reportedTotal + 1_000, complete: true, estimated: true });
      expect(model.total.change).toBeCloseTo(((reportedTotal + 1_000 + 310) / BASELINE['2025-08']) - 1, 10);
      expect(model.totalYearToDate.estimated).toBe(true);
      expect(model.totalYearToDate.change).not.toBeNull();
      expect(model.total.estimated).toBe(true);
      expect(model.trend.estimatedMonths).toEqual(['2026-08']);
      expect(conventional.trend.at(-1)).toMatchObject({ month: '2026-08', estimated: true });
      // Coverage keeps describing real reports only.
      expect(model.coverage.scheduledRoutes.missingDates).toEqual(['2026-08-14']);
      expect(model.coverage.complete).toBe(false);
    });

    it('uses the Saturday and Sunday averages for missing weekend days', () => {
      const model = completeModel({ fixedProjection: dayTypeProjection(without('2026-08-15', '2026-08-16')) });
      expect(model.estimates.days.map(day => [day.date, day.basis, day.riders])).toEqual([
        ['2026-08-15', 'saturday', 600],
        ['2026-08-16', 'sunday', 300],
      ]);
    });

    function modelMissingOnly(date: string) {
      const key = date.slice(0, 7);
      const [year, month] = key.split('-').map(Number);
      const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const dates = Array.from({ length: count }, (_, index) => `${key}-${String(index + 1).padStart(2, '0')}`);
      return buildMonthlyRidershipReportModel({
        baseline: { ...RIDERSHIP_TREND_BASELINE, monthlyTotals: {} },
        todProjection: { ...todProjection(), dailyTotals: Object.fromEntries(dates.filter(day => day !== date).map(day => [day, 10])) },
        reportMonth: key,
        generatedAt: '2028-01-01T00:00:00.000Z',
      });
    }

    it('uses the Saturday average for riders on Civic Holiday', () => {
      const civicDay = completeModel({ fixedProjection: dayTypeProjection(without('2026-08-03')) });
      expect(civicDay.estimates.days[0]).toMatchObject({ riders: 600, basis: 'saturday', holiday: 'Civic Holiday' });
    });

    it.each([
      ['2026-02-16', 'Family Day'], ['2026-07-01', 'Canada Day'], ['2026-09-07', 'Labour Day'], ['2026-12-26', 'Boxing Day'],
    ])('estimates %s (%s) from the Sunday average', (date, holiday) => {
      expect(modelMissingOnly(date).estimates.days).toEqual([expect.objectContaining({ date, holiday, basis: 'sunday' })]);
    });

    it.each([
      ['2026-01-01', "New Year's Day"], ['2026-04-03', 'Good Friday'], ['2026-04-05', 'Easter Sunday'],
      ['2026-05-18', 'Victoria Day'], ['2026-10-12', 'Thanksgiving'], ['2026-12-25', 'Christmas Day'],
      ['2027-03-26', 'Good Friday'], ['2027-05-24', 'Victoria Day'],
    ])('treats %s (%s) as no service, not as a missing day', (date, name) => {
      const model = modelMissingOnly(date);
      const onDemand = service(model, 'onDemand');
      expect(model.estimates.days).toEqual([]);
      expect(model.noServiceDays).toEqual([{ date, name }]);
      expect(onDemand.month.complete).toBe(true);
      expect(onDemand.month.estimated).toBe(false);
      expect(onDemand.month.coverage?.missingDates).toEqual([]);
      expect(model.coverage.onDemand.complete).toBe(true);
    });

    it('keeps riders reported on a no-service holiday', () => {
      const dates = Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`);
      const model = completeModel({
        reportMonth: '2026-10',
        generatedAt: '2026-11-01T15:00:00.000Z',
        fixedProjection: dayTypeProjection(dates),
      });
      expect(service(model, 'conventional').month.coverage?.observedDays).toBe(31);
      expect(model.noServiceDays).toEqual([]);
    });

    it('calculates scheduled hours by service level, with entered official hours taking priority', () => {
      const scheduledDailyHours = { Weekday: 500, Saturday: 450, Sunday: 200 };
      // October 2026: 21 weekdays, 5 Saturdays and 4 Sundays, with Thanksgiving at no service.
      expect(calculateScheduledMonthHours(scheduledDailyHours, '2026-10')).toBe(13_550);
      // September 2026: 21 weekdays, 4 Saturdays and 4 Sundays, plus Labour Day at Sunday service.
      expect(calculateScheduledMonthHours(scheduledDailyHours, '2026-09')).toBe(13_300);
      // August 2026: Civic Holiday runs a Sunday schedule even though its rider estimate uses Saturday.
      expect(calculateScheduledMonthHours(scheduledDailyHours, '2026-08')).toBe(20 * 500 + 5 * 450 + 6 * 200);

      const scheduled = service(completeModel({ scheduledDailyHours: { conventional: scheduledDailyHours } }), 'conventional');
      expect(scheduled.serviceHours).toMatchObject({ current: 13_450, currentSource: 'scheduled', priorYear: null });
      expect(scheduled.ridersPerServiceHour.current).toBeCloseTo(31_000 / 13_450, 10);
      expect(service(completeModel({ scheduledDailyHours: { conventional: scheduledDailyHours } }), 'onDemand').serviceHours.currentSource).toBeNull();
      const onDemandHours = service(completeModel({ scheduledDailyHours: { onDemand: ON_DEMAND_SCHEDULED_DAILY_HOURS } }), 'onDemand');
      // August 2026: 20 weekdays, 5 Saturdays and 6 Sundays.
      expect(onDemandHours.serviceHours).toMatchObject({ current: 2_693.25, currentSource: 'scheduled' });

      const official = service(completeModel({
        scheduledDailyHours: { conventional: scheduledDailyHours },
        serviceHours: { '2026-08': { conventional: 15_000 } },
      }), 'conventional');
      expect(official.serviceHours).toMatchObject({ current: 15_000, currentSource: 'official' });
    });

    it('leaves holidays out of the averages behind other estimates', () => {
      // Civic Holiday (Monday) reports only 100 riders; a missing weekday must not be pulled down by it.
      const projection = dayTypeProjection(without('2026-08-14'));
      projection.dailyTotals['2026-08-03'] = { boardings: 100, performanceSchemaVersion: 14 };
      const model = completeModel({ fixedProjection: projection });
      expect(model.estimates.days[0].riders).toBe(1_000);
    });

    it('estimates up to three days and never a fourth', () => {
      const three = completeModel({ fixedProjection: dayTypeProjection(without('2026-08-11', '2026-08-12', '2026-08-13')) });
      expect(three.estimates.days).toHaveLength(3);
      const four = completeModel({ fixedProjection: dayTypeProjection(without('2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14')) });
      expect(four.estimates.days).toEqual([]);
    });

    it('does not estimate when too few days of that type were reported', () => {
      // October 2026 has four Sundays. Losing three leaves only one to average.
      const octoberDates = Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`);
      const missing = ['2026-10-04', '2026-10-11', '2026-10-18'];
      const model = completeModel({
        reportMonth: '2026-10',
        generatedAt: '2026-11-01T15:00:00.000Z',
        fixedProjection: dayTypeProjection(octoberDates.filter(date => !missing.includes(date))),
      });
      expect(model.estimates.days).toEqual([]);
      expect(service(model, 'conventional').month.complete).toBe(false);
    });

    it('does not estimate today or a future date', () => {
      const model = completeModel({
        fixedProjection: dayTypeProjection(without('2026-08-31')),
        generatedAt: '2026-08-31T14:00:00.000Z',
      });
      expect(model.estimates.days).toEqual([]);
      expect(service(model, 'conventional').month.complete).toBe(false);
    });

    it('keeps estimated days out of the Average Weekday Riders figure', () => {
      const model = completeModel({ fixedProjection: fixedProjection(['2026-08-14']) });
      const weekday = service(model, 'conventional').weekdayAverage;
      expect(weekday.current).toBe(1_000);
      expect(weekday.observedDays).toBe(20);
      expect(weekday.change).toBeNull();
    });

    it('replaces an estimate as soon as the real report exists', () => {
      const model = completeModel();
      expect(model.estimates.days).toEqual([]);
      expect(service(model, 'conventional').month.estimated).toBe(false);
      expect(model.total.estimated).toBe(false);
    });

    it('counts estimates from earlier months of this year', () => {
      const september = Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`);
      const model = completeModel({
        reportMonth: '2026-09',
        generatedAt: '2026-10-01T14:00:00.000Z',
        fixedProjection: dayTypeProjection([...september, ...without('2026-08-14')]),
      });
      expect(model.estimates.days).toEqual([]);
      expect(model.estimates.earlierThisYearDays).toBe(1);
    });

    it('counts estimates in the prior-year month', () => {
      const dates = [
        ...Array.from({ length: 30 }, (_, index) => `2027-09-${String(index + 1).padStart(2, '0')}`),
        ...augustDates(2027).filter(date => date !== '2027-08-10'),
        ...Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`).filter(date => date !== '2026-09-15'),
      ];
      const model = completeModel({
        reportMonth: '2027-09',
        generatedAt: '2027-10-01T14:00:00.000Z',
        fixedProjection: dayTypeProjection(dates),
      });
      expect(model.estimates.days).toEqual([]);
      expect(service(model, 'conventional').month.estimated).toBe(false);
      expect(model.estimates.priorYearDays).toBe(1);
    });
  });

  it('compares Conventional weekday averages with retained prior-year daily evidence', () => {
    const model = completeModel();
    const weekday = service(model, 'conventional').weekdayAverage;

    expect(weekday.supported).toBe(true);
    expect(weekday.current).toBe(1_000);
    expect(weekday.priorYear).toBe(1_200);
    expect(weekday.change).toBeCloseTo(-1 / 6, 10);
    expect(service(model, 'onDemand').weekdayAverage).toMatchObject({ current: 10, priorYear: null, change: null });
    expect(service(model, 'specialized').weekdayAverage.supported).toBe(false);
  });

  it('calculates riders per service hour only from entered official hours', () => {
    const withoutHours = completeModel();
    expect(service(withoutHours, 'conventional').ridersPerServiceHour.current).toBeNull();
    expect(withoutHours.totalRidersPerServiceHour.current).toBeNull();

    const partialHours = completeModel({ serviceHours: { '2026-08': { conventional: 1_000 } } });
    expect(service(partialHours, 'conventional').ridersPerServiceHour.current).toBe(31);
    expect(partialHours.totalRidersPerServiceHour.current).toBeNull();

    const allHours = completeModel({
      serviceHours: {
        '2026-08': { conventional: 1_000, onDemand: 31 },
        '2025-08': { conventional: 1_000 },
      },
    });
    expect(allHours.totalRidersPerServiceHour.current).toBeCloseTo(31_310 / 1_031, 10);
    // The prior-year workbook total includes On Demand, so a Conventional rate would not compare.
    expect(service(allHours, 'conventional').ridersPerServiceHour.priorYear).toBeNull();
    expect(service(allHours, 'conventional').ridersPerServiceHour.change).toBeNull();
  });

  it('compares the all-services rate only when every reported service has last-year riders and hours', () => {
    const model = completeModel({
      specializedMonths: { '2026-08': { reportedTrips: 3_000, priorYearPercent: null }, '2025-08': { reportedTrips: 2_900, priorYearPercent: null } },
      serviceHours: {
        '2026-08': { conventional: 1_000, onDemand: 31, specialized: 1_900 },
        '2025-08': { specialized: 2_000 },
      },
    });
    expect(model.totalRidersPerServiceHour.current).toBeCloseTo((31_310 + 3_000) / (1_000 + 31 + 1_900), 10);
    expect(service(model, 'specialized').ridersPerServiceHour.change).toBeCloseTo((3_000 / 1_900) / (2_900 / 2_000) - 1, 10);
    expect(model.totalRidersPerServiceHour.priorYear).toBeNull();
    expect(model.totalRidersPerServiceHour.change).toBeNull();
  });

  it('builds a 13-month trend on one basis, aligned with the same months one year earlier', () => {
    const model = completeModel();

    expect(model.trend.months).toHaveLength(13);
    expect(model.trend.months[0]).toBe('2025-08');
    expect(model.trend.months.at(-1)).toBe('2026-08');
    expect(model.trend.current[0]).toBe(BASELINE['2025-08']);
    // Workbook months already include On Demand, so daily months add it: the end point matches the headline.
    expect(model.trend.current.at(-1)).toBe(31_310);
    expect(model.trend.priorYear[0]).toBe(BASELINE['2024-08']);
    expect(model.trend.priorYear.at(-1)).toBe(BASELINE['2025-08']);
    expect(service(model, 'onDemand').trend.filter(point => point.total !== null)).toEqual([{ month: '2026-08', total: 310, estimated: false }]);
  });

  it('compares year to date only when every month in both years is complete', () => {
    const model = completeModel();
    const conventional = service(model, 'conventional');
    const months = ['01', '02', '03', '04', '05', '06', '07'];
    const current = months.reduce((sum, month) => sum + BASELINE[`2026-${month}`], 31_310);
    const prior = [...months, '08'].reduce((sum, month) => sum + BASELINE[`2025-${month}`], 0);

    expect(conventional.yearToDate.current).toBeNull();
    expect(service(model, 'onDemand').yearToDate.current).toBeNull();
    expect(model.totalYearToDate.comparedServices).toEqual(['conventional', 'onDemand']);
    expect(model.totalYearToDate.combinedPriorYear).toBe(true);
    expect(model.totalYearToDate.withheldForBasis).toBe(false);
    expect(model.totalYearToDate.current).toBe(current);
    expect(model.totalYearToDate.priorYear).toBe(prior);
    expect(model.totalYearToDate.onDemandPartialMonth).toBe('2026-08');
  });

  it('accepts a partial On Demand start month for year to date, but not for the month itself', () => {
    const lateStart = augustDates().filter(date => date < '2026-08-23');
    const model = completeModel({ todProjection: todProjection(lateStart) });
    const months = ['01', '02', '03', '04', '05', '06', '07'];

    expect(model.total.change).toBeNull();
    expect(model.total.combinedPriorYear).toBe(false);
    expect(model.totalYearToDate.current).toBe(months.reduce((sum, month) => sum + BASELINE[`2026-${month}`], 31_090));
    expect(model.totalYearToDate.change).not.toBeNull();
    expect(model.totalYearToDate.onDemandPartialMonth).toBe('2026-08');
    expect(model.totalYearToDate.withheldForBasis).toBe(false);
  });

  it('withholds year to date when On Demand is incomplete after its start month', () => {
    const september = Array.from({ length: 30 }, (_, index) => `2026-09-${String(index + 1).padStart(2, '0')}`);
    const model = completeModel({
      reportMonth: '2026-09',
      generatedAt: '2026-10-01T14:00:00.000Z',
      fixedProjection: {
        ...fixedProjection(),
        dailyTotals: { ...fixedProjection().dailyTotals, ...Object.fromEntries(september.map(date => [date, { boardings: 1_000, performanceSchemaVersion: 14 }])) },
      },
    });

    expect(model.totalYearToDate.current).toBeNull();
    expect(model.totalYearToDate.withheldForBasis).toBe(true);
    expect(model.totalYearToDate.onDemandPartialMonth).toBeNull();
  });

  it('compares combined weekday riders with a PDF figure that included On Demand', () => {
    const model = completeModel({ combinedWeekdayHistory: COMBINED_WEEKDAY_AVERAGE_HISTORY });

    expect(model.combinedWeekdayAverage?.current).toBe(1_010);
    expect(model.combinedWeekdayAverage?.priorYear).toBe(9_798);
    expect(model.combinedWeekdayAverage?.change).toBeCloseTo((1_010 / 9_798) - 1, 10);
    expect(completeModel().combinedWeekdayAverage).toBeNull();
  });

  it('adds PDF Specialized months, with uploaded months taking priority', () => {
    const months = withSpecializedPdfHistory({ '2025-08': { reportedTrips: 1, priorYearPercent: null } });

    expect(months['2025-10']).toEqual({ reportedTrips: 3_418, priorYearPercent: 101 });
    expect(months['2025-08'].reportedTrips).toBe(1);
    expect(months['2025-12']).toBeUndefined();
    expect(withSpecializedPdfHistory(null)['2025-01'].reportedTrips).toBe(3_000);
  });

  it('flags the On Demand start month on the trend only while its count is partial', () => {
    expect(completeModel().trend.partialOnDemandMonth).toBeNull();

    const fixedDaily = Object.fromEntries(Array.from({ length: 31 }, (_, index) => [
      `2026-08-${String(index + 1).padStart(2, '0')}`,
      { boardings: 1_000, performanceSchemaVersion: 14 },
    ]));
    const partial = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: {
        schemaVersion: 1,
        metric: 'fixed_route_boardings',
        cutoverDate: '2026-08-01',
        baselineHash: RIDERSHIP_TREND_BASELINE.source.sha256,
        dailyTotals: fixedDaily,
        latestServiceDate: '2026-08-31',
        updatedAt: GENERATED_AT,
      },
      todProjection: {
        schemaVersion: 1,
        metric: 'tod_completed_trips',
        dailyTotals: { '2026-08-30': 100, '2026-08-31': 120 },
        latestServiceDate: '2026-08-31',
        updatedAt: GENERATED_AT,
      },
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(partial.trend.partialOnDemandMonth).toBe('2026-08');
    expect(partial.trend.current.at(-1)).toBe(31_220);
  });

  it('counts service days by day type and leaves out no-service holidays', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      reportMonth: '2026-10',
      generatedAt: '2026-11-01T15:00:00.000Z',
    });

    expect(model.dayMix.current).toEqual({ weekday: 21, saturday: 5, sunday: 4 });
    expect(model.dayMix.priorYear).toEqual({ weekday: 22, saturday: 4, sunday: 4 });
  });

  it('does not convert a completely unavailable source into zero', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      reportMonth: '2026-08',
      generatedAt: GENERATED_AT,
    });

    expect(service(model, 'conventional').month.current).toBeNull();
    expect(model.total.current).toBeNull();
    expect(model.total.change).toBeNull();
    expect(model.coverage.scheduledRoutes.observedDays).toBe(0);
  });

  it('resolves the previous Toronto month across year boundaries', () => {
    expect(getPreviousReportMonth(new Date('2027-01-01T15:00:00.000Z'))).toBe('2026-12');
    expect(getPreviousReportMonth(new Date('2026-09-01T14:00:00.000Z'))).toBe('2026-08');
  });
  it('averages Conventional riders by day type against the year so far, leaving out holidays', () => {
    const july = Array.from({ length: 31 }, (_, index) => `2026-07-${String(index + 1).padStart(2, '0')}`);
    const dayOfWeek = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
    const julyValue = (date: string) => (dayOfWeek(date) === 0 ? 400 : dayOfWeek(date) === 6 ? 500 : 800);
    const model = completeModel({ fixedDailyHistory: Object.fromEntries(july.map(date => [date, julyValue(date)])) });
    const rows = model.dayTypeAverages.rows;

    expect(model.dayTypeAverages.firstMonth).toBe('2026-07');
    expect(rows.map(row => row.basis)).toEqual(['weekday', 'saturday', 'sunday']);
    // July 1 (Canada Day) and August 3 (Civic Holiday) are left out.
    const weekday = rows[0];
    expect(weekday.current).toBe(1_000);
    expect(weekday.currentDays).toBe(20);
    expect(weekday.yearDays).toBe(42);
    expect(weekday.yearAverage).toBeCloseTo((22 * 800 + 20 * 1_000) / 42, 6);
    expect(weekday.change).toBeCloseTo(1_000 / weekday.yearAverage - 1, 6);
    expect(rows[1].yearAverage).toBeCloseTo((4 * 500 + 5 * 1_000) / 9, 6);
    expect(rows[2].yearAverage).toBeCloseTo((4 * 400 + 5 * 1_000) / 9, 6);
  });

  it('prefers the projection over the history and shows no row without a reported day', () => {
    const history = { '2026-08-04': 1, '2026-07-07': 1_000 };
    const model = completeModel({ fixedProjection: fixedProjection(augustDates().filter(isWeekend)), fixedDailyHistory: history });
    expect(model.dayTypeAverages.rows.map(row => row.basis)).toEqual(['weekday']);
    // The projection's 1,000 wins over the history's 1 on August 4; July 7 adds one day.
    expect(model.dayTypeAverages.rows[0].current).toBe(1_000);
    expect(model.dayTypeAverages.rows[0].yearDays).toBe(21);
    expect(model.dayTypeAverages.rows[0].yearAverage).toBe(1_000);

    const empty = completeModel({ fixedProjection: null, fixedDailyHistory: null });
    expect(empty.dayTypeAverages).toEqual({ rows: [], firstMonth: null });
  });
});
