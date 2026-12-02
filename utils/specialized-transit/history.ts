import {
  SPECIALIZED_TRANSIT_HISTORY_SCHEMA_VERSION,
  type SpecializedTransitHistory,
  type SpecializedTransitHistoryMonth,
} from './types';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const VALUE_KEYS = ['ridership', 'liveHours', 'totalHours', 'deadheadHours', 'serviceHours'] as const;

// The ridership column label is not checked: the source workbook has "Feb" and "Risership" there.
const HOUR_COLUMN_LABELS: Array<[offset: number, pattern: RegExp]> = [
  [1, /^live hours?$/],
  [2, /^total hours?$/],
  [3, /^dh$/],
  [4, /^hours?\s*-\s*dh$/],
];

export type SpecializedTransitHistoryParseResult = Pick<SpecializedTransitHistory, 'months' | 'checks'>;

const label = (value: unknown) => String(value ?? '').trim().toLowerCase();
const round1 = (value: number) => Math.round(value * 10) / 10;
const formatNumber = (value: number) => value.toLocaleString('en-CA');
const monthKey = (year: number, monthIndex: number) => `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
const monthName = (key: string) => `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;

function readCell(value: unknown, where: string, whole = false): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (whole && !Number.isInteger(value))) {
    throw new Error(`${where} has a value that is not valid: ${String(value)}.`);
  }
  return value;
}

/**
 * Reads the Ridership & Hours workbook sheets as rows of cells.
 * A month block is a row of month names above a row that contains "Year", so the
 * single-row `Data Chart` sheet is not read. The file must hold all 12 month blocks once.
 */
export function parseSpecializedTransitHistoryRows(sheets: unknown[][][]): SpecializedTransitHistoryParseResult {
  const months: Record<string, SpecializedTransitHistoryMonth> = {};
  const checks: string[] = [];
  const blocksFound = new Set<number>();

  for (const rows of sheets) {
    for (let r = 0; r + 1 < rows.length; r += 1) {
      const yearColumn = (rows[r + 1] ?? []).findIndex(cell => label(cell) === 'year');
      if (yearColumn < 0) continue;
      (rows[r] ?? []).forEach((cell, column) => {
        const monthIndex = MONTH_NAMES.findIndex(name => name.toLowerCase() === label(cell));
        if (monthIndex < 0) return;
        const name = MONTH_NAMES[monthIndex];
        if (blocksFound.has(monthIndex)) throw new Error(`The workbook has more than one ${name} block.`);
        blocksFound.add(monthIndex);
        for (const [offset, pattern] of HOUR_COLUMN_LABELS) {
          if (!pattern.test(label(rows[r + 1][column + offset]))) {
            throw new Error(`The ${name} columns are not in the expected order: Ridership, Live hours, Total Hours, DH, Hours - DH.`);
          }
        }
        for (let y = r + 2; y < rows.length; y += 1) {
          const year = rows[y]?.[yearColumn];
          if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) break;
          const where = `${name} ${year}`;
          const ridership = readCell(rows[y][column], where, true);
          const liveHours = readCell(rows[y][column + 1], where);
          const totalHours = readCell(rows[y][column + 2], where);
          const deadheadHours = readCell(rows[y][column + 3], where);
          const sourceServiceHours = readCell(rows[y][column + 4], where);
          if ([ridership, liveHours, totalHours, deadheadHours, sourceServiceHours].every(value => value === null)) continue;

          const serviceHours = totalHours !== null && deadheadHours !== null
            ? round1(totalHours - deadheadHours)
            : sourceServiceHours;
          if (sourceServiceHours !== null && serviceHours !== null && Math.abs(sourceServiceHours - serviceHours) > 0.051) {
            checks.push(`${where}: Hours - DH is ${formatNumber(sourceServiceHours)}, but Total Hours minus DH is ${formatNumber(serviceHours)}. The app uses ${formatNumber(serviceHours)}.`);
          }
          if (ridership === null) checks.push(`${where}: hours are entered but ridership is blank.`);
          months[monthKey(year, monthIndex)] = { ridership, liveHours, totalHours, deadheadHours, serviceHours };
        }
      });
    }
  }

  const missing = MONTH_NAMES.filter((_, index) => !blocksFound.has(index));
  if (missing.length > 0) {
    throw new Error(`This is not a Specialized Transit Ridership & Hours workbook. Missing month blocks: ${missing.join(', ')}.`);
  }
  if (Object.keys(months).length === 0) throw new Error('The workbook has no monthly values.');

  const keys = Object.keys(months).sort();
  keys.forEach((key, index) => {
    const previous = keys[index - 1];
    const year = Number(key.slice(0, 4));
    const monthNumber = Number(key.slice(5));
    const previousExpected = monthNumber === 1 ? monthKey(year - 1, 11) : monthKey(year, monthNumber - 2);
    const value = months[key].ridership;
    if (previous === previousExpected && value !== null && value === months[previous].ridership) {
      checks.push(`${monthName(key)}: ridership (${formatNumber(value)}) is the same as ${monthName(previous)}. Confirm it against the source report.`);
    }
  });
  return { months, checks };
}

/** Validates a stored history record. Throws when any field is not the expected shape. */
export function parseSpecializedTransitHistory(value: unknown): SpecializedTransitHistory {
  const invalid = () => new Error('Stored Specialized Transit history is invalid.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== SPECIALIZED_TRANSIT_HISTORY_SCHEMA_VERSION
    || !record.months || typeof record.months !== 'object' || Array.isArray(record.months)
    || !Array.isArray(record.checks) || !record.checks.every(check => typeof check === 'string')
    || typeof record.sourceFileName !== 'string'
    || typeof record.updatedAt !== 'string'
    || typeof record.updatedBy !== 'string') {
    throw invalid();
  }
  const months: Record<string, SpecializedTransitHistoryMonth> = {};
  for (const [key, entry] of Object.entries(record.months as Record<string, unknown>)) {
    if (!MONTH_KEY.test(key) || !entry || typeof entry !== 'object') throw invalid();
    const source = entry as Record<string, unknown>;
    for (const field of VALUE_KEYS) {
      const fieldValue = source[field];
      if (fieldValue !== null && (typeof fieldValue !== 'number' || !Number.isFinite(fieldValue) || fieldValue < 0)) throw invalid();
    }
    months[key] = {
      ridership: source.ridership as number | null,
      liveHours: source.liveHours as number | null,
      totalHours: source.totalHours as number | null,
      deadheadHours: source.deadheadHours as number | null,
      serviceHours: source.serviceHours as number | null,
    };
  }
  return {
    schemaVersion: SPECIALIZED_TRANSIT_HISTORY_SCHEMA_VERSION,
    months,
    checks: record.checks as string[],
    sourceFileName: record.sourceFileName,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  };
}

export interface SpecializedTransitHistoryYear {
  year: number;
  monthsReported: number;
  riders: number;
  /** Change against the same months last year. Null when any of those months is missing. */
  change: number | null;
  serviceHours: number | null;
  ridersPerServiceHour: number | null;
  deadheadShare: number | null;
}

export interface SpecializedTransitHistorySummary {
  latestMonth: string;
  latest: {
    riders: number;
    priorRiders: number | null;
    change: number | null;
    ridersPerServiceHour: number | null;
    priorRidersPerServiceHour: number | null;
    deadheadShare: number | null;
    priorDeadheadShare: number | null;
  };
  yearToDate: {
    monthsReported: number;
    riders: number;
    priorRiders: number | null;
    change: number | null;
  };
  /** Newest year first. */
  years: SpecializedTransitHistoryYear[];
  currentYear: number;
  byMonth: Array<{ month: string; current: number | null; prior: number | null }>;
}

const ratioChange = (current: number, prior: number) => (prior > 0 ? (current / prior) - 1 : null);

function monthRate(month: SpecializedTransitHistoryMonth | undefined): number | null {
  return month?.ridership != null && month.serviceHours ? month.ridership / month.serviceHours : null;
}

function monthDeadheadShare(month: SpecializedTransitHistoryMonth | undefined): number | null {
  return month?.deadheadHours != null && month.totalHours ? month.deadheadHours / month.totalHours : null;
}

function sumRidership(months: Record<string, SpecializedTransitHistoryMonth>, keys: string[]): number | null {
  let total = 0;
  for (const key of keys) {
    const riders = months[key]?.ridership;
    if (riders == null) return null;
    total += riders;
  }
  return total;
}

/** Derives the long-term figures. Returns null when no month has ridership. */
export function summarizeSpecializedTransitHistory(
  history: Pick<SpecializedTransitHistory, 'months'>,
): SpecializedTransitHistorySummary | null {
  const { months } = history;
  const withRiders = Object.keys(months).filter(key => months[key].ridership !== null).sort();
  const latestMonth = withRiders.at(-1);
  if (!latestMonth) return null;
  const priorKey = (key: string) => `${Number(key.slice(0, 4)) - 1}${key.slice(4)}`;
  const currentYear = Number(latestMonth.slice(0, 4));

  const yearNumbers = [...new Set(withRiders.map(key => Number(key.slice(0, 4))))].sort((a, b) => b - a);
  const years = yearNumbers.map((year): SpecializedTransitHistoryYear => {
    const keys = withRiders.filter(key => key.startsWith(`${year}-`));
    const riders = sumRidership(months, keys) ?? 0;
    const prior = sumRidership(months, keys.map(priorKey));
    // Rates use only months that have both values in the fraction.
    const rated = keys.filter(key => months[key].serviceHours !== null);
    const serviceHours = rated.reduce((sum, key) => sum + months[key].serviceHours!, 0);
    const shared = keys.filter(key => months[key].deadheadHours !== null && months[key].totalHours !== null);
    const totalHours = shared.reduce((sum, key) => sum + months[key].totalHours!, 0);
    return {
      year,
      monthsReported: keys.length,
      riders,
      change: prior === null ? null : ratioChange(riders, prior),
      serviceHours: serviceHours > 0 ? round1(serviceHours) : null,
      ridersPerServiceHour: serviceHours > 0 ? (sumRidership(months, rated) ?? 0) / serviceHours : null,
      deadheadShare: totalHours > 0 ? shared.reduce((sum, key) => sum + months[key].deadheadHours!, 0) / totalHours : null,
    };
  });

  const latest = months[latestMonth];
  const prior = months[priorKey(latestMonth)];
  const currentYearMonths = withRiders.filter(key => key.startsWith(`${currentYear}-`));
  const ytdRiders = sumRidership(months, currentYearMonths) ?? 0;
  const ytdPrior = sumRidership(months, currentYearMonths.map(priorKey));

  return {
    latestMonth,
    latest: {
      riders: latest.ridership!,
      priorRiders: prior?.ridership ?? null,
      change: prior?.ridership != null ? ratioChange(latest.ridership!, prior.ridership) : null,
      ridersPerServiceHour: monthRate(latest),
      priorRidersPerServiceHour: monthRate(prior),
      deadheadShare: monthDeadheadShare(latest),
      priorDeadheadShare: monthDeadheadShare(prior),
    },
    yearToDate: {
      monthsReported: currentYearMonths.length,
      riders: ytdRiders,
      priorRiders: ytdPrior,
      change: ytdPrior === null ? null : ratioChange(ytdRiders, ytdPrior),
    },
    years,
    currentYear,
    byMonth: MONTH_NAMES.map((name, index) => ({
      month: name.slice(0, 3),
      current: months[monthKey(currentYear, index)]?.ridership ?? null,
      prior: months[monthKey(currentYear - 1, index)]?.ridership ?? null,
    })),
  };
}
