import { describe, expect, it } from 'vitest';
import {
  parseSpecializedTransitHistory,
  parseSpecializedTransitHistoryRows,
  summarizeSpecializedTransitHistory,
} from '../utils/specialized-transit/history';
import type { SpecializedTransitHistory, SpecializedTransitHistoryMonth } from '../utils/specialized-transit/types';

const FIRST_BLOCK = ['January', 'February', 'March ', 'April', 'May', 'June'];
const SECOND_BLOCK = ['July', 'August', 'September ', 'October', 'November ', 'December'];
type Row = [ridership: number | null, live: number | null, total: number | null, dh: number | null, net: number | null];
const BLANK: Row = [null, null, null, null, null];

/** Builds a workbook laid out as the source file is: two rows of six month blocks. */
function blockRows(names: string[], years: number[], value: (name: string, year: number) => Row, ridershipLabel = 'Ridership') {
  const header: unknown[] = [null];
  const labels: unknown[] = ['Year'];
  names.forEach(name => {
    header.push(name, null, null, null, null, null);
    labels.push(ridershipLabel, 'Live hours', 'Total Hours', 'DH', 'Hours - DH', null);
  });
  return [
    header,
    labels,
    ...years.map(year => [year, ...names.flatMap(name => [...value(name.trim(), year), null])]),
  ];
}

function workbook(value: (name: string, year: number) => Row, years = [2025, 2026]): unknown[][][] {
  return [[
    ['Specialized Transit Ridership and Hours (2019 - 2026)'],
    [],
    ...blockRows(FIRST_BLOCK, years, value, 'Feb'),
    [],
    ...blockRows(SECOND_BLOCK, years, value, 'Risership'),
  ]];
}

describe('parseSpecializedTransitHistoryRows', () => {
  it('reads each month by its block heading, keeps blanks as missing and ignores wrong ridership labels', () => {
    const { months } = parseSpecializedTransitHistoryRows(workbook((name, year) => {
      if (name === 'October' && year === 2026) return [3156, 1695.4, 2083.7, 221.3, 1862.3999999999999];
      if (name === 'February' && year === 2025) return [2444, null, 1772.7, 234, 1538.7];
      return BLANK;
    }));
    expect(Object.keys(months).sort()).toEqual(['2025-02', '2026-10']);
    expect(months['2026-10']).toEqual({ ridership: 3156, liveHours: 1695.4, totalHours: 2083.7, deadheadHours: 221.3, serviceHours: 1862.4 });
    expect(months['2025-02'].liveHours).toBeNull();
  });

  it('uses total minus deadhead and reports a source value that disagrees', () => {
    const { months, checks } = parseSpecializedTransitHistoryRows(workbook((name, year) => (
      name === 'January' && year === 2025 ? [1504, null, 1560.7, 395.2, 1168.5] : BLANK
    )));
    expect(months['2025-01'].serviceHours).toBe(1165.5);
    expect(checks).toEqual(['January 2025: Hours - DH is 1,168.5, but Total Hours minus DH is 1,165.5. The app uses 1,165.5.']);
  });

  it('reports consecutive months with the same ridership, including across a year end', () => {
    const { checks } = parseSpecializedTransitHistoryRows(workbook((name, year) => {
      if (year === 2025 && (name === 'November' || name === 'December')) return [3237, null, 2300, 300, 2000];
      if (year === 2026 && name === 'January') return [3237, null, 2300, 300, 2000];
      if (year === 2026 && name === 'March') return [3237, null, 2300, 300, 2000];
      return BLANK;
    }));
    expect(checks).toEqual([
      'December 2025: ridership (3,237) is the same as November 2025. Confirm it against the source report.',
      'January 2026: ridership (3,237) is the same as December 2025. Confirm it against the source report.',
    ]);
  });

  it('ignores a chart sheet whose single month row has no Year row below it', () => {
    const chartSheet = [
      [null, 'January', 'February'],
      [2026, 9999, 9999],
    ];
    const { months } = parseSpecializedTransitHistoryRows([
      ...workbook((name, year) => (name === 'January' && year === 2026 ? [2892, 1577.9, 1978, 245.9, 1732.1] : BLANK)),
      chartSheet,
    ]);
    expect(months['2026-01'].ridership).toBe(2892);
  });

  it('rejects a file that is not this workbook, moved columns and non-numeric values', () => {
    expect(() => parseSpecializedTransitHistoryRows([[['Route', 'Riders'], ['8A', 10]]])).toThrow(/not a Specialized Transit/);
    const moved = workbook(() => BLANK);
    moved[0][3][2] = 'Total Hours';
    expect(() => parseSpecializedTransitHistoryRows(moved)).toThrow(/January columns are not in the expected order/);
    const text = workbook(() => BLANK);
    text[0][4][1] = 'n/a';
    expect(() => parseSpecializedTransitHistoryRows(text)).toThrow(/January 2025 has a value that is not valid/);
  });
});

describe('parseSpecializedTransitHistory', () => {
  const stored: SpecializedTransitHistory = {
    schemaVersion: 1,
    months: { '2026-10': { ridership: 1, liveHours: null, totalHours: 2, deadheadHours: 1, serviceHours: 1 } },
    checks: [],
    sourceFileName: 'file.xlsx',
    updatedAt: '2026-11-03T00:00:00.000Z',
    updatedBy: 'manager',
  };

  it('accepts a valid record and rejects a bad month key or value', () => {
    expect(parseSpecializedTransitHistory(stored).months['2026-10'].ridership).toBe(1);
    expect(() => parseSpecializedTransitHistory({ ...stored, months: { '2026-13': stored.months['2026-10'] } })).toThrow();
    expect(() => parseSpecializedTransitHistory({ ...stored, months: { '2026-10': { ...stored.months['2026-10'], ridership: 'x' } } })).toThrow();
  });
});

describe('summarizeSpecializedTransitHistory', () => {
  const month = (ridership: number | null, serviceHours: number | null, totalHours: number | null = null, deadheadHours: number | null = null): SpecializedTransitHistoryMonth => ({
    ridership, liveHours: null, totalHours, deadheadHours, serviceHours,
  });

  it('compares the latest month and year to date with the same months last year', () => {
    const summary = summarizeSpecializedTransitHistory({
      months: {
        '2025-09': month(100, 50),
        '2025-10': month(200, 100, 110, 10),
        '2025-11': month(999, 999),
        '2026-09': month(120, 60),
        '2026-10': month(150, 100, 125, 25),
      },
    })!;
    expect(summary.latestMonth).toBe('2026-10');
    expect(summary.latest.change).toBeCloseTo(-0.25);
    expect(summary.latest.ridersPerServiceHour).toBeCloseTo(1.5);
    expect(summary.latest.priorRidersPerServiceHour).toBeCloseTo(2);
    expect(summary.latest.deadheadShare).toBeCloseTo(0.2);
    expect(summary.yearToDate).toEqual({ monthsReported: 2, riders: 270, priorRiders: 300, change: expect.closeTo(-0.1) });
    expect(summary.years[0]).toMatchObject({ year: 2026, monthsReported: 2, riders: 270, serviceHours: 160, change: expect.closeTo(-0.1) });
    expect(summary.byMonth[9]).toEqual({ month: 'Oct', current: 150, prior: 200 });
    expect(summary.byMonth[10]).toEqual({ month: 'Nov', current: null, prior: 999 });
  });

  it('withholds a comparison when a matching prior-year month is missing', () => {
    const summary = summarizeSpecializedTransitHistory({
      months: { '2025-10': month(200, 100), '2026-09': month(120, 60), '2026-10': month(150, null) },
    })!;
    expect(summary.yearToDate.priorRiders).toBeNull();
    expect(summary.yearToDate.change).toBeNull();
    expect(summary.years[0].change).toBeNull();
    expect(summary.latest.ridersPerServiceHour).toBeNull();
    // The year's rate leaves out the month that has no hours.
    expect(summary.years[0].ridersPerServiceHour).toBeCloseTo(2);
  });

  it('returns null when no month has ridership', () => {
    expect(summarizeSpecializedTransitHistory({ months: { '2026-10': month(null, 10) } })).toBeNull();
  });
});
