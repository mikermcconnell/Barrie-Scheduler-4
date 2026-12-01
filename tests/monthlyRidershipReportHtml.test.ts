import { describe, expect, it } from 'vitest';
import { RIDERSHIP_TREND_BASELINE } from '../utils/ridership-trends/baseline';
import { buildMonthlyRidershipReportModel } from '../utils/ridership-trends/monthlyReport';
import type { TodRidershipProjectionV1 } from '../utils/ridership-trends/tod';
import type { RidershipTrendProjectionV1 } from '../utils/ridership-trends/types';
import {
  buildMonthlyRidershipChangeChartSvg,
  buildMonthlyRidershipReportHtml,
  buildMonthlyRidershipReportText,
  buildMonthlyRidershipSummary,
  buildMonthlyRidershipTrendChartSvg,
  MONTHLY_RIDERSHIP_CHANGE_CHART_CID,
  MONTHLY_RIDERSHIP_LOGO_CID,
  MONTHLY_RIDERSHIP_TREND_CHART_CID,
  renderMonthlyRidershipCharts,
} from '../functions/src/monthlyRidershipReportHtml';

const dates = Array.from({ length: 31 }, (_, index) => `2026-08-${String(index + 1).padStart(2, '0')}`);
const fixedProjection: RidershipTrendProjectionV1 = {
  schemaVersion: 1,
  metric: 'fixed_route_boardings',
  cutoverDate: '2026-08-01',
  baselineHash: RIDERSHIP_TREND_BASELINE.source.sha256,
  dailyTotals: Object.fromEntries(dates.map(date => [date, { boardings: 7_000, performanceSchemaVersion: 14 }])),
  latestServiceDate: '2026-08-31',
  updatedAt: '2026-09-01T14:00:00.000Z',
};
const todProjection: TodRidershipProjectionV1 = {
  schemaVersion: 1,
  metric: 'tod_completed_trips',
  dailyTotals: Object.fromEntries(dates.map(date => [date, 100])),
  latestServiceDate: '2026-08-31',
  updatedAt: '2026-09-01T14:00:00.000Z',
};

function model(overrides: Partial<Parameters<typeof buildMonthlyRidershipReportModel>[0]> = {}) {
  return buildMonthlyRidershipReportModel({
    baseline: RIDERSHIP_TREND_BASELINE,
    fixedProjection,
    todProjection,
    specializedMonths: { '2026-08': { reportedTrips: 7_350, priorYearPercent: 96 } },
    serviceHours: { '2026-08': { conventional: 15_800 } },
    reportMonth: '2026-08',
    generatedAt: '2026-09-01T14:00:00.000Z',
    ...overrides,
  });
}

/** Every data table, so a test can check column counts. */
function dataTables(html: string): string[] {
  return html.split('<table class="dt"').slice(1).map(part => part.slice(0, part.indexOf('</table>')));
}

describe('monthly ridership report rendering', () => {
  it('renders every section and inline image', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model(), brandLogoCid: MONTHLY_RIDERSHIP_LOGO_CID });

    expect(html).toContain('Barrie Transit Monthly Ridership - August 2026');
    expect(html).toContain('#044C7C');
    expect(html).toContain('Total August Ridership');
    expect(html).toContain('227,450');
    for (const heading of ['Year to Date', 'Change From Last Year', '13-Month Trend', 'Service Efficiency']) {
      expect(html).toContain(heading);
    }
    expect(html).toContain('Transit ON Demand');
    expect(html).toContain('Specialized');
    expect(html).not.toContain('Ridership by Service');
    expect(html).toContain('Specialized change is from the August source report.');
    expect(html).toContain(`src="cid:${MONTHLY_RIDERSHIP_LOGO_CID}"`);
    expect(html).toContain(`src="cid:${MONTHLY_RIDERSHIP_CHANGE_CHART_CID}"`);
    expect(html).toContain(`src="cid:${MONTHLY_RIDERSHIP_TREND_CHART_CID}"`);
    expect(html).not.toContain('cid:monthly-ridership-sparkline-');
    expect(html).not.toContain('End-of-Year Pace');
    expect(html).not.toContain('Five-Year View');
    expect(html).not.toContain('Context Notes');
    expect(html).not.toContain('text-transform:uppercase');
  });

  it('keeps data tables to four columns or fewer so they fit on a phone', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model() });
    const tables = dataTables(html);

    expect(tables.length).toBeGreaterThanOrEqual(2);
    for (const table of tables) {
      const header = table.slice(table.indexOf('<tr>'), table.indexOf('</tr>'));
      expect(header.match(/scope="col"/g)?.length ?? 0).toBeLessThanOrEqual(4);
    }
  });

  it('avoids markup that Outlook on the desktop ignores, and declares structure for screen readers', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model() });

    expect(html).not.toContain('calc(');
    expect(html).not.toContain('border-radius');
    expect(html).not.toContain('box-shadow');
    expect(html).not.toContain('-apple-system');
    expect(html).not.toMatch(/font-weight:[89]00/);
    expect(html).not.toMatch(/<div[^>]*style="[^"]*\bpadding:\d+px \d+px/);
    expect(html).toContain('<h1 ');
    expect(html).toContain('<h2 ');
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
    expect(html).toContain('name="color-scheme"');
    expect(html).not.toContain('<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">');
  });

  it('opens with a summary and repeats it in the hidden inbox preview', () => {
    const current = model();
    const html = buildMonthlyRidershipReportHtml({ model: current });
    const summary = buildMonthlyRidershipSummary(current);

    expect(summary).toMatch(/^Riders (fell|rose) \d+\.\d% from August 2025\./);
    expect(html).toContain('mso-hide:all');
    expect(html).toContain(`227,450 riders. ${summary}`);
  });

  it('names the calendar difference between the two years', () => {
    const october = Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`)
      .filter(date => date !== '2026-10-12');
    const current = model({
      reportMonth: '2026-10',
      generatedAt: '2026-11-01T15:00:00.000Z',
      fixedProjection: { ...fixedProjection, dailyTotals: Object.fromEntries(october.map(date => [date, { boardings: 7_000, performanceSchemaVersion: 14 }])) },
      todProjection: { ...todProjection, dailyTotals: Object.fromEntries(october.map(date => [date, 100])) },
      specializedMonths: null,
    });

    expect(buildMonthlyRidershipSummary(current)).toContain('October 2026 had one fewer weekday and one more Saturday.');
  });

  it('says partial figures are partial, in the summary and beside the total', () => {
    const fixedDays = Object.fromEntries(Object.entries(fixedProjection.dailyTotals).filter(([date]) => date > '2026-08-10'));
    const current = model({ fixedProjection: { ...fixedProjection, dailyTotals: fixedDays } });
    const html = buildMonthlyRidershipReportHtml({ model: current });

    expect(buildMonthlyRidershipSummary(current)).toContain('Some August 2026 reports are missing, so these figures are partial.');
    expect(html).toContain('Partial month. Conventional: 21 of 31 days reported.');
  });

  it('says in the top box when a service is left out of the total', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model({ specializedMonths: null, serviceHours: null }) });

    expect(html).toContain('August Ridership, Reported Services');
    expect(html).not.toContain('Total August Ridership');
    expect(html).toContain('<b>Specialized is not yet reported</b> and is left out of both years.');
    expect(html).toContain('Conventional + Transit ON Demand');
  });

  it('leaves out empty efficiency columns and absent comparisons instead of showing placeholders', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model({ specializedMonths: null, serviceHours: null }) });

    expect(html).toContain('not yet reported');
    expect(html).not.toContain('Official service hours not yet entered');
    expect(html).not.toContain('Official hours not yet entered');
    expect(html).not.toContain('Riders per Service Hour');
    expect(html).not.toContain('Not available from the monthly source report');
    expect(html).not.toContain('No comparison yet');
    expect(html).toContain('Conventional and Transit ON Demand riders per month');
    expect(dataTables(html).join('')).not.toContain('&mdash;');
    expect(html).not.toContain('Year to date counts Transit ON Demand');
    expect(html).not.toContain('has not reported');
  });

  it('renders an explicit partial-evidence warning and withholds the comparison', () => {
    const partial = model({
      fixedProjection: { ...fixedProjection, dailyTotals: {} },
      todProjection: { ...todProjection, dailyTotals: {} },
      specializedMonths: null,
    });
    const html = buildMonthlyRidershipReportHtml({ model: partial });

    expect(html).toContain('Some Days Are Missing');
    expect(html).toContain('Conventional: no days reported');
    expect(partial.total.change).toBeNull();
    expect(html).not.toContain('>*</span>');
    expect(html).not.toContain('Figures marked *');
  });

  it('marks estimated figures and names each estimated day in the notice, footer and text', () => {
    const { '2026-08-03': _civicDay, ...fixedDays } = fixedProjection.dailyTotals;
    const { '2026-08-03': _civicDayTod, ...todDays } = todProjection.dailyTotals;
    const estimated = model({
      fixedProjection: { ...fixedProjection, dailyTotals: fixedDays },
      todProjection: { ...todProjection, dailyTotals: todDays },
    });
    const html = buildMonthlyRidershipReportHtml({ model: estimated });
    const text = buildMonthlyRidershipReportText(estimated);

    const note = '* August 3 (Civic Holiday) had no report, so it is estimated from the average August Saturday: '
      + 'Conventional 7,000 riders (3.2% of its total), Transit ON Demand 100 riders (3.2% of its total).';

    // A quiet footnote, not a headline warning.
    expect(html).not.toContain('Some Days Are Missing');
    expect(html).not.toContain('Some Days Are Estimated');
    expect(html).not.toContain('#FFF7E6');
    expect(html).toContain(note);
    expect(html.indexOf(note)).toBeGreaterThan(html.indexOf('Service Efficiency'));
    expect(html).toContain('>*</span>');
    expect(html).toContain('* August 2026 includes estimated days.');
    expect(html).toContain('Figures marked * include estimates.');
    expect(html).toContain('Average weekday riders uses reported days only.');
    expect(html).toContain('Missing days without an estimate are excluded, not counted as zero.');
    expect(text).toContain('Conventional: 217,000*');
    expect(text).toContain(note);
    expect(estimated.total.change).not.toBeNull();
  });

  it('notes a no-service holiday without a warning, and labels scheduled hours beside the rate', () => {
    const october = Array.from({ length: 31 }, (_, index) => `2026-10-${String(index + 1).padStart(2, '0')}`)
      .filter(date => date !== '2026-10-12');
    const current = model({
      reportMonth: '2026-10',
      generatedAt: '2026-11-01T15:00:00.000Z',
      fixedProjection: { ...fixedProjection, dailyTotals: Object.fromEntries(october.map(date => [date, { boardings: 7_000, performanceSchemaVersion: 14 }])) },
      todProjection: { ...todProjection, dailyTotals: Object.fromEntries(october.map(date => [date, 100])) },
      specializedMonths: null,
      serviceHours: null,
      scheduledDailyHours: { conventional: { Weekday: 500, Saturday: 450, Sunday: 200 }, onDemand: { Weekday: 100, Saturday: 80, Sunday: 50 } },
    });
    const html = buildMonthlyRidershipReportHtml({ model: current });

    expect(html).not.toContain('Some Days Are Missing');
    expect(html).not.toContain('>*</span>');
    expect(html).toContain('No service on October 12 (Thanksgiving).');
    expect(html).not.toContain('Riders per service hour uses scheduled hours');
    expect(html).not.toContain('Not yet available');
    expect(html).not.toContain('compared with 2025');
    expect(buildMonthlyRidershipTrendChartSvg(current)).toContain('October &#8217;25');
    expect(buildMonthlyRidershipTrendChartSvg(current)).not.toContain('Oct &#8217;25');
    expect(html).toContain('Scheduled hours.');
    expect(html).not.toContain('No 2025 figure');
    expect(buildMonthlyRidershipReportText(current)).toContain('No service on October 12 (Thanksgiving).');
    expect(buildMonthlyRidershipReportText(current)).not.toContain('Year to date counts Transit ON Demand');
  });

  it('removes a whole section when it has nothing to show, and adds it back when it does', async () => {
    const empty = model({
      baseline: { ...RIDERSHIP_TREND_BASELINE, monthlyTotals: {} },
      fixedProjection: null,
      todProjection: null,
      specializedMonths: null,
      serviceHours: null,
    });
    const html = buildMonthlyRidershipReportHtml({ model: empty });
    expect(html).not.toContain('Change From Last Year');
    expect(html).not.toContain('Service Efficiency');
    expect((await renderMonthlyRidershipCharts(empty)).map(chart => chart.cid)).not.toContain(MONTHLY_RIDERSHIP_CHANGE_CHART_CID);

    const withComparison = buildMonthlyRidershipReportHtml({ model: model() });
    expect(withComparison).toContain('Change From Last Year');
    expect(withComparison).toContain('Service Efficiency');
  }, 30_000);

  it('hides the change chart when one bar would only repeat the headline', async () => {
    const oneBar = model({ specializedMonths: null, serviceHours: null });
    expect(oneBar.total.change).not.toBeNull();

    expect(buildMonthlyRidershipReportHtml({ model: oneBar })).not.toContain('Change From Last Year');
    expect((await renderMonthlyRidershipCharts(oneBar)).map(chart => chart.cid)).toEqual([MONTHLY_RIDERSHIP_TREND_CHART_CID]);
  }, 30_000);

  it('keeps a service in Service Efficiency when it has only one metric', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model({ specializedMonths: null, serviceHours: null }) });
    const efficiency = html.slice(html.indexOf('Service Efficiency'), html.indexOf('Sources:'));
    expect(efficiency).toContain('Transit ON Demand');
    expect(efficiency).not.toContain('Specialized -');
    expect(efficiency).not.toMatch(/>Specialized</);
  });

  it('keeps the missing-days warning for a service that cannot be estimated', () => {
    const fixedDays = Object.fromEntries(Object.entries(fixedProjection.dailyTotals).filter(([date]) => date !== '2026-08-14'));
    const todDays = Object.fromEntries(Object.entries(todProjection.dailyTotals).filter(([date]) => date > '2026-08-10'));
    const mixed = model({
      fixedProjection: { ...fixedProjection, dailyTotals: fixedDays },
      todProjection: { ...todProjection, dailyTotals: todDays },
    });
    const html = buildMonthlyRidershipReportHtml({ model: mixed });

    expect(html).toContain('Some Days Are Missing');
    expect(html).toContain('Missing days without an estimate are excluded from the totals');
    expect(html).toContain('* August 14 had no report, so it is estimated from the average August weekday: Conventional 7,000 riders');
    expect(mixed.services[1].month.estimated).toBe(false);
  });

  it('draws only compared services in the change chart', () => {
    const changeChart = buildMonthlyRidershipChangeChartSvg(model());
    expect(changeChart).not.toContain('No comparison yet');
    expect(changeChart).not.toContain('Transit ON Demand');
    expect(changeChart).not.toContain('Conventional');
    expect(changeChart).toContain('Specialized');
    expect(changeChart).toContain('All Services');
  });

  it('places each trend label on the side where its own line ends', () => {
    const current = model();
    const labelY = (svg: string, name: string) => Number(new RegExp(`y="([\\d.]+)"[^>]*>${name}<`).exec(svg)?.[1]);

    const priorHigher = buildMonthlyRidershipTrendChartSvg({
      ...current,
      trend: { ...current.trend, current: [...current.trend.current.slice(0, -1), 230_000], priorYear: [...current.trend.priorYear.slice(0, -1), 240_000] },
    });
    expect(labelY(priorHigher, 'Year Before')).toBeLessThan(labelY(priorHigher, 'This Year'));

    const currentHigher = buildMonthlyRidershipTrendChartSvg({
      ...current,
      trend: { ...current.trend, current: [...current.trend.current.slice(0, -1), 240_000], priorYear: [...current.trend.priorYear.slice(0, -1), 230_000] },
    });
    expect(labelY(currentHigher, 'This Year')).toBeLessThan(labelY(currentHigher, 'Year Before'));
  });

  it('marks a part month of On Demand with an open dot, and keeps the trend readable on a phone', () => {
    const current = model();
    const svg = buildMonthlyRidershipTrendChartSvg({
      ...current,
      trend: { ...current.trend, partialOnDemandMonth: current.trend.months[10] },
    });

    expect(svg).toContain('fill="#FFFFFF" stroke="#044C7C"');
    expect(svg).not.toContain('<polygon');
    expect(svg).not.toContain('font-size="11"');
    expect(buildMonthlyRidershipTrendChartSvg(current)).not.toContain('fill="#FFFFFF" stroke="#044C7C"');
  });

  it('puts key values in chart alt text', () => {
    const html = buildMonthlyRidershipReportHtml({ model: model() });
    expect(html).toMatch(/alt="Conventional and Transit ON Demand riders per month for the last 13 months\. August 2026: [\d,]+\./);
    expect(html).toMatch(/alt="Change in riders from last year\. Specialized: -4\.0%/);
  });

  it('builds real PNG charts and a useful plain-text fallback', async () => {
    const current = model();
    const charts = await renderMonthlyRidershipCharts(current);
    const text = buildMonthlyRidershipReportText(current);

    expect(charts.map(chart => chart.cid)).toEqual([
      MONTHLY_RIDERSHIP_CHANGE_CHART_CID,
      MONTHLY_RIDERSHIP_TREND_CHART_CID,
    ]);
    for (const chart of charts) expect(chart.png.subarray(0, 4)).toEqual(Buffer.from([137, 80, 78, 71]));
    expect(text).toContain(buildMonthlyRidershipSummary(current));
    expect(text).toContain('Total ridership: 227,450');
    expect(text).toContain('Conventional: 217,000');
    expect(text).toContain('Transit ON Demand: 3,100\n');
    expect(text).not.toContain('no comparison yet');
    expect(text).toContain('Specialized: 7,350 (-4.0% vs August 2025)');
    expect(text).toMatch(/Year to date: [\d,]+ \([+-]\d+\.\d% vs 2025\)/);
    expect(text).toMatch(/Average weekday riders: [\d,]+/);
    const withHours = model({ serviceHours: { '2026-08': { conventional: 15_800, onDemand: 500, specialized: 1_000 } } });
    expect(buildMonthlyRidershipReportText(withHours)).toMatch(/Riders per service hour: \d+\.\d/);
  }, 30_000);

  it('says in plain text when a service is left out of the total', () => {
    const text = buildMonthlyRidershipReportText(model({ specializedMonths: null }));
    expect(text).toContain('This total leaves out Specialized, which is not yet reported.');
  });
  it('compares each day type with the year average, and shows no placeholder text for missing comparisons', () => {
    const july = Array.from({ length: 31 }, (_, index) => `2026-07-${String(index + 1).padStart(2, '0')}`);
    const withHistory = model({ fixedDailyHistory: Object.fromEntries(july.map(date => [date, 5_000])) });
    const html = buildMonthlyRidershipReportHtml({ model: withHistory });
    const text = buildMonthlyRidershipReportText(withHistory);

    expect(html).toContain('Average Day');
    expect(html).toContain('compared with the 2026 average for the same day type (July to August). Holidays are left out.');
    expect(html).toContain('2026 Average');
    expect(buildMonthlyRidershipSummary(withHistory)).toMatch(/Weekday bus riders were \d+\.\d% above the 2026 weekday average\./);
    expect(text).toContain('Average day, scheduled bus riders (August vs 2026 average, July to August; holidays left out):');
    expect(text).toMatch(/Weekday: 7,000 vs [\d,]+ \(\+\d+\.\d%\)/);

    const bare = model({ fixedProjection: null, todProjection: null, specializedMonths: null, serviceHours: null });
    const bareHtml = buildMonthlyRidershipReportHtml({ model: bare });
    for (const phrase of ['navailable', 'not available', 'Not yet available', 'No comparison', 'figure.', 'Comparisons need', 'Year to date is not shown', 'Average Day']) {
      expect(bareHtml).not.toContain(phrase);
      expect(buildMonthlyRidershipReportText(bare)).not.toContain(phrase);
    }
  });
});
