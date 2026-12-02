import { describe, expect, it } from 'vitest';
import { RIDERSHIP_TREND_BASELINE } from '../utils/ridership-trends/baseline';
import { buildMonthlyRidershipReportModel } from '../utils/ridership-trends/monthlyReportV1';
import type { TodRidershipProjectionV1 } from '../utils/ridership-trends/tod';
import type { RidershipTrendProjectionV1 } from '../utils/ridership-trends/types';
import {
  buildMonthlyRidershipChartSvg,
  buildMonthlyRidershipReportHtml,
  buildMonthlyRidershipReportText,
  MONTHLY_RIDERSHIP_CHART_CID,
  MONTHLY_RIDERSHIP_LOGO_CID,
  renderMonthlyRidershipChartPng,
} from '../functions/src/monthlyRidershipReportHtmlV1';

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
function completeModel() {
  return buildMonthlyRidershipReportModel({
    baseline: RIDERSHIP_TREND_BASELINE,
    fixedProjection,
    todProjection,
    reportMonth: '2026-08',
    generatedAt: '2026-09-01T14:00:00.000Z',
  });
}

describe('monthly ridership report rendering', () => {
  it('renders the Barrie-blue email, logo, coverage, and inline chart', () => {
    const model = completeModel();
    const html = buildMonthlyRidershipReportHtml({ model, brandLogoCid: MONTHLY_RIDERSHIP_LOGO_CID });

    expect(html).toContain('Barrie Transit Monthly Ridership - August 2026');
    expect(html).toContain('#044C7C');
    expect(html).toContain('Total August Ridership');
    expect(html).toContain('Scheduled Bus Service');
    expect(html).toContain('On Demand Service');
    expect(html).not.toContain('Monthly coverage complete');
    expect(html).toContain('Ridership So Far This Year');
    expect(html).toContain('End-of-Year Pace (Estimated)');
    expect(html).toContain('Ridership was 18.2% lower than August 2025. The year so far is');
    expect(html).toContain('18.2% lower than August 2025 (269,090)');
    expect(html).toContain('day-type-cell');
    expect(html).not.toContain('Change from August 2025');
    expect(html).not.toContain('text-transform:uppercase');
    expect(html).toContain(`src="cid:${MONTHLY_RIDERSHIP_LOGO_CID}"`);
    expect(html).toContain(`src="cid:${MONTHLY_RIDERSHIP_CHART_CID}"`);
    expect(html).toContain('Five-Year View');
    expect(html).not.toContain('Sources and Limits');
    expect(html).not.toContain('About the Numbers');
    expect(html).not.toContain('Generated automatically');
    expect(html).not.toContain('Specialized Ridership Chart');
  });

  it('marks and explains an estimated day instead of warning about missing days', () => {
    const { '2026-08-12': _missing, ...dailyTotals } = fixedProjection.dailyTotals;
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: { ...fixedProjection, dailyTotals },
      todProjection,
      reportMonth: '2026-08',
      generatedAt: '2026-09-01T14:00:00.000Z',
    });
    const html = buildMonthlyRidershipReportHtml({ model });
    const note = 'August 12 had no report, so it is estimated from the average August weekday: scheduled bus 7,000.';

    expect(html).not.toContain('Some Days Are Missing');
    expect(html).not.toContain('omparison unavailable');
    expect(html).toContain('220,100*');
    expect(html).toContain('30 of 31 days reported; 1 estimated*');
    expect(html).toContain(note);
    expect(html.indexOf(note)).toBeGreaterThan(html.indexOf('Specialized Transit'));
    expect(buildMonthlyRidershipReportText(model)).toContain(note);
  });

  it('shows Specialized in its own section, with or without a report', () => {
    const model = completeModel();
    expect(buildMonthlyRidershipReportHtml({ model })).toContain('August report not received yet');

    model.specialized.month = { total: 3_252, priorYearTotal: 3_237, yearOverYearChange: (3_252 / 3_237) - 1 };
    const html = buildMonthlyRidershipReportHtml({ model });
    expect(html).toContain('not included in any total above');
    expect(html).toContain('0.5% higher than August 2025 (3,237)');
    expect(html).toContain('220,100');
    expect(buildMonthlyRidershipReportText(model)).toContain('August ridership: 3,252 (0.5% higher than August 2025 (3,237))');
  });

  it('renders an explicit partial-evidence warning and withholds the comparison', () => {
    const model = buildMonthlyRidershipReportModel({
      baseline: RIDERSHIP_TREND_BASELINE,
      fixedProjection: { ...fixedProjection, dailyTotals: {} },
      todProjection: { ...todProjection, dailyTotals: {} },
      reportMonth: '2026-08',
      generatedAt: '2026-09-01T14:00:00.000Z',
    });
    const html = buildMonthlyRidershipReportHtml({ model });

    expect(html).toContain('Some Days Are Missing');
    expect(html).toContain('Missing days are excluded from the totals; they are not counted as zero');
    expect(html).toContain('August 2025 comparison not available');
    expect(html).not.toContain('Ridership was');
    expect(html).toContain('No scheduled bus days reported');
  });

  it('builds a real PNG and a useful plain-text fallback', async () => {
    const model = completeModel();
    const svg = buildMonthlyRidershipChartSvg(model);
    const png = await renderMonthlyRidershipChartPng(model);
    const text = buildMonthlyRidershipReportText(model);

    expect(svg).toContain('<svg');
    expect(svg).not.toContain('Running Total of Riders by Year');
    expect(svg).toContain('2,348,346');
    // Five year lines plus the dashed pace line.
    expect(svg.match(/<path /g)).toHaveLength(6);
    expect(svg).toContain('stroke-dasharray');
    expect(svg).toMatch(/2026 {2}[\d.]+M pace/);
    const withoutPace = buildMonthlyRidershipChartSvg({
      ...model,
      projectedAnnualScheduledRoutes: { ...model.projectedAnnualScheduledRoutes, total: null },
    });
    expect(withoutPace).not.toContain('stroke-dasharray');
    expect(withoutPace).not.toContain(' pace');
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.length).toBeLessThan(600_000);
    expect(text).toContain('Total ridership: 220,100');
    expect(text).toContain('End-of-year pace (estimated):');
    expect(text).toContain('Ridership counts trips taken, not unique people');
  });
});
