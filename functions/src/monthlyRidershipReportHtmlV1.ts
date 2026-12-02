// Template 1 of the monthly ridership email (scheduled bus and On Demand only).
// Kept so the scheduled send can stay on the original email until template 2 is switched on.
import sharp from 'sharp';
import type {
  MonthlyRidershipDayType,
  MonthlyRidershipReportModel,
  MonthlyRidershipSpecializedPeriod,
} from '../../utils/ridership-trends/monthlyReportV1';

export const MONTHLY_RIDERSHIP_CHART_CID = 'monthly-ridership-chart';
export const MONTHLY_RIDERSHIP_LOGO_CID = 'barrie-transit-logo';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeXml(value: string): string {
  return escapeHtml(value);
}

function formatNumber(value: number | null): string {
  return value === null ? '&mdash;' : Math.round(value).toLocaleString('en-CA');
}

function formatPlainNumber(value: number | null): string {
  return value === null ? 'unavailable' : Math.round(value).toLocaleString('en-CA');
}

/** "11.2% lower than November 2025 (263,525)", or "No change from ..." when it rounds to zero. */
function describeChange(change: number, priorLabel: string, priorTotal: number | null = null): string {
  const percent = Math.abs(change * 100).toFixed(1);
  const prior = priorTotal === null ? '' : ` (${formatPlainNumber(priorTotal)})`;
  return percent === '0.0'
    ? `No change from ${priorLabel}${prior}`
    : `${percent}% ${change > 0 ? 'higher' : 'lower'} than ${priorLabel}${prior}`;
}

function changeColor(change: number | null): string {
  if (change === null || Math.abs(change * 100).toFixed(1) === '0.0') return '#475569';
  return change > 0 ? '#166534' : '#9A3412';
}

function formatAxisValue(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return Math.round(value).toString();
}

function sourceCoverageText(model: MonthlyRidershipReportModel, source: 'scheduledRoutes' | 'onDemand'): string {
  const { coverage, estimatedDays } = model[source];
  if (coverage.complete) return `All ${coverage.expectedDays} days reported`;
  if (coverage.observedDays === 0) return `No ${source === 'scheduledRoutes' ? 'scheduled bus' : 'On Demand'} days reported`;
  if (estimatedDays.length > 0) {
    return `${coverage.observedDays} of ${coverage.expectedDays} days reported; ${estimatedDays.length} estimated*`;
  }
  return `${coverage.observedDays} of ${coverage.expectedDays} days reported; ${coverage.missingDates.length} missing`;
}

const ESTIMATE_BASIS_LABELS = { weekday: 'weekday', saturday: 'Saturday', sunday: 'Sunday' } as const;
const SOURCE_LABELS = { conventional: 'scheduled bus', onDemand: 'On Demand', specialized: 'Specialized' } as const;

function star(estimated: boolean): string {
  return estimated ? '*' : '';
}

/** One line per estimated date, then what the mark means. Empty when nothing is estimated. */
function estimateNotes(model: MonthlyRidershipReportModel): string[] {
  const earlierDays = model.yearToDateScheduledRoutes.earlierEstimatedDays;
  if (model.estimatedDays.length === 0 && earlierDays === 0) return [];
  const monthName = MONTH_NAMES[model.month - 1];
  const notes = [...new Set(model.estimatedDays.map(day => day.date))].sort().map(date => {
    const days = model.estimatedDays.filter(day => day.date === date);
    const holiday = days[0].holiday ? ` (${days[0].holiday})` : '';
    const figures = days.map(day => `${SOURCE_LABELS[day.service]} ${day.riders.toLocaleString('en-CA')}`);
    return `* ${monthName} ${Number.parseInt(date.slice(8), 10)}${holiday} had no report, so it is estimated from the average ${monthName} ${ESTIMATE_BASIS_LABELS[days[0].basis]}: ${figures.join(', ')}.`;
  });
  if (earlierDays > 0) {
    notes.push(`* Ridership so far this year includes ${earlierDays} estimated ${earlierDays === 1 ? 'day' : 'days'} from earlier months.`);
  }
  notes.push('Figures marked * include estimates. Real counts replace estimates in later reports if the files arrive.');
  return notes;
}

function specializedDetail(period: MonthlyRidershipSpecializedPeriod, priorLabel: string, missing: string): string {
  if (period.total === null) return missing;
  if (period.yearOverYearChange === null) return `${priorLabel} comparison not available`;
  return describeChange(period.yearOverYearChange, priorLabel, period.priorYearTotal);
}

/** The month and year-to-date comparisons, shared by the HTML and plain-text emails. */
function comparisonDetails(model: MonthlyRidershipReportModel): {
  month: string;
  yearToDate: string;
  projected: string;
  summary: string;
} {
  const monthName = MONTH_NAMES[model.month - 1];
  const priorYear = model.reportYear - 1;
  const range = model.month === 1 ? 'January' : `January-${monthName}`;
  const monthChange = model.priorYearShare === null ? null : model.priorYearShare - 1;
  const ytd = model.yearToDateScheduledRoutes;
  const projectedChange = model.projectedAnnualScheduledRoutes.yearOverYearChange;
  const sentence = (subject: string, change: number, priorLabel: string) => {
    const text = describeChange(change, priorLabel);
    return text.startsWith('No change') ? `${subject} about the same as ${priorLabel}.` : `${subject} ${text}.`;
  };
  return {
    month: monthChange === null
      ? `${monthName} ${priorYear} comparison not available`
      : describeChange(monthChange, `${monthName} ${priorYear}`, model.priorYearScheduledTotal),
    yearToDate: !ytd.complete
      ? `Partial ridership through ${monthName}`
      : ytd.yearOverYearChange === null
        ? `Ridership through ${monthName}; comparison unavailable`
        : describeChange(ytd.yearOverYearChange, `${range} ${priorYear}`),
    projected: projectedChange === null
      ? 'Available when all days have been reported'
      : describeChange(projectedChange, `the ${priorYear} full-year total`),
    summary: [
      ...(monthChange === null ? [] : [sentence('Ridership was', monthChange, `${monthName} ${priorYear}`)]),
      // In January the year so far is the same month, so it would repeat the first sentence.
      ...(ytd.yearOverYearChange === null || model.month === 1
        ? []
        : [sentence('The year so far is', ytd.yearOverYearChange, `the same months of ${priorYear}`)]),
    ].join(' '),
  };
}

function specializedDetails(model: MonthlyRidershipReportModel): { month: string; yearToDate: string } {
  const monthName = MONTH_NAMES[model.month - 1];
  const range = model.month === 1 ? 'January' : `January-${monthName}`;
  return {
    month: specializedDetail(model.specialized.month, `${monthName} ${model.reportYear - 1}`, `${monthName} report not received yet`),
    yearToDate: specializedDetail(model.specialized.yearToDate, `${range} ${model.reportYear - 1}`, 'Available when every month has been reported'),
  };
}

function dayTypeComparisonLabel(model: MonthlyRidershipReportModel): string {
  const first = model.dayTypeYearAverageFirstMonth;
  const firstName = first ? MONTH_NAMES[Number.parseInt(first.slice(5, 7), 10) - 1] : null;
  const monthName = MONTH_NAMES[model.month - 1];
  const range = firstName && firstName !== monthName ? ` (${firstName} to ${monthName})` : '';
  return `Scheduled bus, compared with the ${model.reportYear} average${range}. Holidays are left out.`;
}

const MONTH_TICKS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Full-year pace to draw on the chart. Null in December and when the year to date is incomplete. */
function chartPace(model: MonthlyRidershipReportModel): number | null {
  return model.month < 12 ? model.projectedAnnualScheduledRoutes.total : null;
}

/** Running total of riders since January: one line per year, the report year in bold. */
export function buildMonthlyRidershipChartSvg(model: MonthlyRidershipReportModel): string {
  const width = 800;
  const height = 460;
  const margin = { top: 22, right: 178, bottom: 46, left: 74 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const known = (series: MonthlyRidershipReportModel['chart']['series'][number]) => series.points
    .filter((point): point is typeof point & { cumulativeTotal: number } => point.cumulativeTotal !== null);
  const pace = chartPace(model);
  const maxValue = Math.max(...model.chart.series.flatMap(series => known(series).map(point => point.cumulativeTotal)), pace ?? 0, 1);
  const step = [50_000, 100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000].find(size => maxValue / size <= 5) ?? 10_000_000;
  // Half steps keep the lines spread out instead of leaving an empty band at the top.
  const top = Math.ceil(maxValue / (step / 2)) * (step / 2);
  const x = (month: number) => margin.left + ((month - 1) / 11) * plotWidth;
  const y = (value: number) => margin.top + plotHeight - ((value / top) * plotHeight);

  const grid = Array.from({ length: Math.floor(top / step) + 1 }, (_, index) => {
    const value = index * step;
    return `<line x1="${margin.left}" y1="${y(value)}" x2="${margin.left + plotWidth}" y2="${y(value)}" stroke="#E2E8F0" stroke-width="2" />
      <text x="${margin.left - 12}" y="${y(value) + 6}" text-anchor="end" fill="#64748B" font-size="17">${escapeXml(formatAxisValue(value))}</text>`;
  }).join('\n');
  const ticks = MONTH_TICKS.map((label, index) => {
    const month = index + 1;
    if (index % 2 !== 0 && month !== model.month) return '';
    // Skip a neighbour of the report month so the labels do not touch.
    if (month !== model.month && Math.abs(month - model.month) === 1) return '';
    const current = month === model.month;
    return `<text x="${x(month)}" y="${height - 16}" text-anchor="middle" fill="${current ? '#0F172A' : '#64748B'}" font-size="17" font-weight="${current ? 800 : 400}">${label}</text>`;
  }).join('\n');
  const line = (series: MonthlyRidershipReportModel['chart']['series'][number]) => known(series)
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${x(point.month).toFixed(1)},${y(point.cumulativeTotal).toFixed(1)}`).join(' ');

  const earlier = model.chart.series.filter(series => series.year !== model.reportYear && known(series).length > 0);
  // Year labels sit at the right edge, pushed apart so they never overlap.
  const labels = earlier
    .map(series => ({ year: series.year, value: known(series).at(-1)!.cumulativeTotal, y: y(known(series).at(-1)!.cumulativeTotal) }))
    .concat(pace === null ? [] : [{ year: model.reportYear, value: pace, y: y(pace) }])
    .sort((a, b) => a.y - b.y);
  for (let index = 1; index < labels.length; index += 1) {
    if (labels[index].y - labels[index - 1].y < 21) labels[index].y = labels[index - 1].y + 21;
  }
  const priorYear = model.reportYear - 1;
  const earlierMarks = `${earlier.map(series => `<path d="${line(series)}" fill="none" stroke="${series.year === priorYear ? '#475569' : '#B4C0CC'}" stroke-width="${series.year === priorYear ? 3 : 2}" stroke-linejoin="round" />`).join('\n')}
      ${labels.map(label => {
        const isPace = label.year === model.reportYear;
        const fill = isPace ? '#044C7C' : label.year === priorYear ? '#334155' : '#64748B';
        return `<text x="${margin.left + plotWidth + 12}" y="${label.y + 6}" fill="${fill}" font-size="17" font-weight="${isPace || label.year === priorYear ? 800 : 400}">${label.year}  ${escapeXml(formatAxisValue(label.value))}${isPace ? ' pace' : ''}</text>`;
      }).join('\n')}`;

  // A white outline keeps a label readable where a line passes behind it.
  const callout = (month: number, baseline: number, text: string, fill: string, size: number) => {
    const at = `x="${Math.min(Math.max(x(month), margin.left + 54), margin.left + plotWidth - 48)}" y="${baseline}" text-anchor="middle" font-size="${size}" font-weight="800"`;
    return `<text ${at} fill="#FFFFFF" stroke="#FFFFFF" stroke-width="6" stroke-linejoin="round">${escapeXml(text)}</text><text ${at} fill="${fill}">${escapeXml(text)}</text>`;
  };
  const current = model.chart.series.find(series => series.year === model.reportYear);
  const latest = current ? known(current).at(-1) : undefined;
  const prior = latest
    ? earlier.find(series => series.year === priorYear)?.points.find(point => point.month === latest.month)?.cumulativeTotal ?? null
    : null;
  const mark = latest?.partial ? ' partial' : star(model.yearToDateScheduledRoutes.estimated);
  const currentY = latest ? y(latest.cumulativeTotal) : 0;
  const priorY = prior === null ? null : y(prior);
  // This year's label goes on the side away from last year's line, unless it would run off the plot.
  const labelAbove = currentY + 62 > margin.top + plotHeight || (priorY !== null && priorY > currentY && currentY - 46 > margin.top);
  // December already has last year's total at the right edge; close points have no room for a second label.
  const showPrior = latest !== undefined && priorY !== null && latest.month < 12 && Math.abs(priorY - currentY) >= 40
    && (priorY > currentY) === labelAbove;
  const currentMarks = current && latest
    ? `<path d="${line(current)}" fill="none" stroke="#044C7C" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" />
      ${pace === null ? '' : `<path d="M${x(latest.month).toFixed(1)},${currentY.toFixed(1)}L${x(12).toFixed(1)},${y(pace).toFixed(1)}" fill="none" stroke="#044C7C" stroke-width="4" stroke-dasharray="9 6" />
      <circle cx="${x(12)}" cy="${y(pace)}" r="6" fill="#FFFFFF" stroke="#044C7C" stroke-width="3" />`}
      ${priorY === null || (!labelAbove && priorY > currentY) ? '' : `<circle cx="${x(latest.month)}" cy="${priorY}" r="6" fill="#475569" stroke="#FFFFFF" stroke-width="2.5" />`}
      <circle cx="${x(latest.month)}" cy="${currentY}" r="8" fill="#044C7C" stroke="#FFFFFF" stroke-width="2.5" />
      ${showPrior && priorY !== null ? callout(latest.month, priorY + 29, formatPlainNumber(prior), '#334155', 17) : ''}
      ${callout(latest.month, labelAbove ? currentY - 38 : currentY + 38, `${formatPlainNumber(latest.cumulativeTotal)}${mark}`, '#0F172A', 20)}
      ${callout(latest.month, labelAbove ? currentY - 18 : currentY + 59, String(model.reportYear), '#044C7C', 18)}`
    : `<text x="${margin.left + 12}" y="${margin.top + 24}" fill="#64748B" font-size="17">${model.reportYear} unavailable</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" rx="28" fill="#FFFFFF" />
    <g font-family="Arial, sans-serif">
      ${grid}
      ${ticks}
      ${earlierMarks}
      ${currentMarks}
    </g>
  </svg>`;
}

export async function renderMonthlyRidershipChartPng(model: MonthlyRidershipReportModel): Promise<Buffer> {
  return sharp(Buffer.from(buildMonthlyRidershipChartSvg(model)))
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

function metricCell(params: {
  label: string;
  value: string;
  detail: string;
  background: string;
  border: string;
  width?: string;
}): string {
  return `<td class="metric-cell" width="${params.width ?? '33.33%'}" valign="top" style="padding:0 5px 10px;">
    <div style="min-height:83px;background:${params.background};border:2px solid ${params.border};border-radius:18px;padding:14px 16px;">
      <div style="font-size:13px;line-height:17px;font-weight:800;color:#334155;">${escapeHtml(params.label)}</div>
      <div style="margin-top:8px;font-size:29px;line-height:34px;font-weight:900;color:#0F172A;">${params.value}</div>
      <div style="margin-top:6px;font-size:12px;line-height:18px;color:#475569;">${escapeHtml(params.detail)}</div>
    </div>
  </td>`;
}

function dayTypeCard(
  model: MonthlyRidershipReportModel,
  dayType: MonthlyRidershipDayType,
  label: string,
): string {
  const metric = model.dayTypes[dayType];
  const changeText = metric.change === null ? 'Comparison unavailable' : describeChange(metric.change, 'average');
  return `<td class="day-type-cell" width="33.33%" valign="top" style="padding:0 5px 10px;">
    <div style="min-height:70px;background:#F8FAFC;border:1px solid #CBD9E2;border-radius:14px;padding:14px;">
      <div style="font-size:12px;line-height:16px;font-weight:800;color:#044C7C;">${escapeHtml(label)}</div>
      <div style="margin-top:7px;font-size:23px;line-height:27px;font-weight:900;color:#0F172A;">${formatNumber(metric.average)}</div>
      <div style="margin-top:4px;font-size:12px;line-height:16px;font-weight:900;color:${changeColor(metric.change)};">${escapeHtml(changeText)}</div>
    </div>
  </td>`;
}

export function buildMonthlyRidershipReportHtml(input: {
  model: MonthlyRidershipReportModel;
  chartCid?: string;
  brandLogoCid?: string;
}): string {
  const { model } = input;
  const chartCid = input.chartCid ?? MONTHLY_RIDERSHIP_CHART_CID;
  const monthName = MONTH_NAMES[model.month - 1];
  const complete = model.allTransit.complete;
  const partialCoverageNotice = complete ? '' : `<tr><td style="padding:18px 20px 0;">
    <div style="background:#FFF7E6;border:2px solid #F4C56A;border-radius:16px;padding:14px 16px;color:#854D0E;">
      <div style="font-size:14px;font-weight:900;">Some Days Are Missing</div>
      <div style="margin-top:5px;font-size:12px;line-height:18px;">
        Scheduled bus service: ${escapeHtml(sourceCoverageText(model, 'scheduledRoutes'))}. On Demand service: ${escapeHtml(sourceCoverageText(model, 'onDemand'))}.
        Missing days${model.estimatedDays.length > 0 ? ' without an estimate' : ''} are excluded from the totals; they are not counted as zero.
      </div>
    </div>
  </td></tr>`;
  const specialized = specializedDetails(model);
  const notes = estimateNotes(model);
  const estimateFootnote = notes.length === 0 ? '' : `<tr><td style="padding:14px 20px 0;">
          <div style="border-top:1px solid #DCE5EC;padding-top:12px;font-size:11px;line-height:17px;color:#64748B;">
            ${notes.map(note => `<div>${escapeHtml(note)}</div>`).join('')}
          </div>
        </td></tr>`;
  const details = comparisonDetails(model);
  const summary = details.summary === '' ? '' : `<tr><td style="padding:18px 26px 0;font-size:16px;line-height:24px;color:#0F172A;">${escapeHtml(details.summary)}</td></tr>`;
  const brand = input.brandLogoCid
    ? `<img src="cid:${escapeHtml(input.brandLogoCid)}" width="190" alt="Barrie Transit" style="display:block;width:190px;max-width:100%;height:auto;border:0;" />`
    : `<div style="font-size:30px;line-height:32px;font-weight:900;color:#044C7C;letter-spacing:-.03em;">Barrie Transit <span style="color:#74CCEA;">&gt;&gt;</span></div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Barrie Transit Monthly Ridership - ${escapeHtml(monthName)} ${model.reportYear}</title>
  <style>
    @media only screen and (max-width:620px) {
      .report-shell { width:100% !important; }
      .metric-cell { display:block !important; width:100% !important; padding-left:0 !important; padding-right:0 !important; }
      .day-type-cell { display:block !important; width:100% !important; padding-left:0 !important; padding-right:0 !important; }
      .header-cell { display:block !important; width:100% !important; text-align:left !important; padding-bottom:14px !important; }
      .chart-image { width:100% !important; height:auto !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#F2F5F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#F2F5F7;">
    <tr><td align="center" style="padding:22px 10px;">
      <table role="presentation" class="report-shell" width="660" cellspacing="0" cellpadding="0" border="0" style="width:660px;max-width:660px;background:#FFFFFF;border:3px solid #044C7C;border-radius:24px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,.08);">
        <tr><td style="padding:24px 26px 20px;border-bottom:1px solid #DCE5EC;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            <td class="header-cell" width="58%" valign="top">
              <div style="font-size:13px;line-height:17px;font-weight:900;color:#044C7C;">Monthly Ridership Report</div>
              <div style="margin-top:6px;font-size:31px;line-height:36px;font-weight:900;color:#0F172A;">${escapeHtml(monthName)} ${model.reportYear}</div>
              <div style="margin-top:7px;font-size:13px;line-height:20px;color:#475569;">Passenger boardings across scheduled bus and On Demand service.</div>
            </td>
            <td class="header-cell" width="42%" align="right" valign="top">${brand}</td>
          </tr></table>
        </td></tr>

        ${summary}
        ${partialCoverageNotice}

        <tr><td style="padding:18px 20px 0;">
          <div style="background:#EEF8FC;border:2px solid #74CCEA;border-radius:20px;padding:18px;">
            <div style="font-size:15px;line-height:19px;font-weight:900;color:#044C7C;">Total ${escapeHtml(monthName)} Ridership</div>
            <div style="margin-top:7px;font-size:36px;line-height:40px;font-weight:900;color:#0F172A;">${formatNumber(model.allTransit.total)}${star(model.allTransit.estimated)}</div>
            <div style="margin-top:6px;font-size:14px;line-height:20px;font-weight:800;color:${changeColor(model.priorYearShare === null ? null : model.priorYearShare - 1)};">${escapeHtml(details.month)}</div>
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:8px;border-collapse:separate;border-spacing:0 6px;">
            <tr>
              <td style="padding:9px 12px;background:#F8FAFC;border-left:4px solid #4AA7D2;font-size:12px;color:#334155;white-space:nowrap;"><strong>Scheduled Bus Service</strong> &nbsp; ${formatNumber(model.scheduledRoutes.total)}${star(model.scheduledRoutes.estimatedDays.length > 0)}</td>
              <td align="right" style="padding:9px 12px;background:#F8FAFC;font-size:11px;color:#64748B;">${escapeHtml(sourceCoverageText(model, 'scheduledRoutes'))}</td>
            </tr>
            <tr>
              <td style="padding:9px 12px;background:#FAF8FF;border-left:4px solid #A78BFA;font-size:12px;color:#334155;white-space:nowrap;"><strong>On Demand Service</strong> &nbsp; ${formatNumber(model.onDemand.total)}${star(model.onDemand.estimatedDays.length > 0)}</td>
              <td align="right" style="padding:9px 12px;background:#FAF8FF;font-size:11px;color:#64748B;">${escapeHtml(sourceCoverageText(model, 'onDemand'))}</td>
            </tr>
          </table>
        </td></tr>

        <tr><td style="padding:6px 15px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            ${metricCell({ label: 'Ridership So Far This Year', value: `${formatNumber(model.yearToDateScheduledRoutes.total)}${star(model.yearToDateScheduledRoutes.estimated)}`, detail: details.yearToDate, background: '#F0F9FF', border: '#74CCEA', width: '50%' })}
            ${metricCell({ label: 'End-of-Year Pace (Estimated)', value: `${formatNumber(model.projectedAnnualScheduledRoutes.total)}${star(model.projectedAnnualScheduledRoutes.total !== null && model.yearToDateScheduledRoutes.estimated)}`, detail: details.projected, background: '#F5F3FF', border: '#A78BFA', width: '50%' })}
          </tr></table>
        </td></tr>

        <tr><td style="padding:10px 15px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            <td style="padding:0 5px;"><div style="font-size:18px;font-weight:900;color:#044C7C;">Average Daily Ridership</div></td>
          </tr></table>
          <div style="padding:4px 5px 0;font-size:11px;line-height:16px;color:#64748B;">${escapeHtml(dayTypeComparisonLabel(model))}</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:10px;"><tr>
            ${dayTypeCard(model, 'weekday', 'Weekdays')}
            ${dayTypeCard(model, 'saturday', 'Saturdays')}
            ${dayTypeCard(model, 'sunday', 'Sundays')}
          </tr></table>
        </td></tr>

        <tr><td style="padding:24px 20px 0;">
          <div style="font-size:18px;font-weight:900;color:#044C7C;">Five-Year View</div>
          <div style="margin-top:4px;font-size:12px;line-height:18px;color:#64748B;">Running total of scheduled bus and On Demand riders since January. The blue line is ${model.reportYear} and the dark grey line is ${model.reportYear - 1}. Totals on the right are for the full year.${chartPace(model) === null ? '' : ` ${model.reportYear} is not finished, so the dashed line shows its end-of-year pace.`}</div>
          <div style="margin-top:12px;border:2px solid #B8CBD8;border-radius:18px;padding:8px;background:#FFFFFF;">
            <img class="chart-image" src="cid:${escapeHtml(chartCid)}" width="600" alt="Running total of riders since January, one line for each of the past five years" style="display:block;width:600px;max-width:100%;height:auto;border:0;" />
          </div>
        </td></tr>

        <tr><td style="padding:24px 15px 0;">
          <div style="padding:0 5px;font-size:18px;font-weight:900;color:#044C7C;">Specialized Transit</div>
          <div style="padding:4px 5px 10px;font-size:12px;line-height:18px;color:#64748B;">Accessible door-to-door service. Reported separately and not included in any total above.</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            ${metricCell({ label: `${monthName} Ridership`, value: formatNumber(model.specialized.month.total), detail: specialized.month, background: '#F8FAFC', border: '#B8CBD8', width: '50%' })}
            ${metricCell({ label: 'Ridership So Far This Year', value: formatNumber(model.specialized.yearToDate.total), detail: specialized.yearToDate, background: '#F8FAFC', border: '#B8CBD8', width: '50%' })}
          </tr></table>
        </td></tr>

        ${estimateFootnote}

        <tr><td style="height:20px;line-height:20px;font-size:1px;">&nbsp;</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function buildMonthlyRidershipReportText(model: MonthlyRidershipReportModel): string {
  const monthName = MONTH_NAMES[model.month - 1];
  const dayTypeLine = (dayType: MonthlyRidershipDayType, label: string) => {
    const metric = model.dayTypes[dayType];
    const change = metric.change === null
      ? `${model.reportYear} comparison unavailable`
      : describeChange(metric.change, `the ${model.reportYear} average`, metric.yearAverage);
    return `${label} average: ${formatPlainNumber(metric.average)} (${metric.observedDays} reported days; ${change})`;
  };
  const specialized = specializedDetails(model);
  const notes = estimateNotes(model);
  const details = comparisonDetails(model);
  return [
    `Barrie Transit Monthly Ridership - ${monthName} ${model.reportYear}`,
    '',
    ...(details.summary === '' ? [] : [details.summary, '']),
    `Total ridership: ${formatPlainNumber(model.allTransit.total)}${star(model.allTransit.estimated)} (${details.month})`,
    `Scheduled bus service: ${formatPlainNumber(model.scheduledRoutes.total)}${star(model.scheduledRoutes.estimatedDays.length > 0)} (${sourceCoverageText(model, 'scheduledRoutes')})`,
    `On Demand service: ${formatPlainNumber(model.onDemand.total)}${star(model.onDemand.estimatedDays.length > 0)} (${sourceCoverageText(model, 'onDemand')})`,
    `Ridership so far this year: ${formatPlainNumber(model.yearToDateScheduledRoutes.total)}${star(model.yearToDateScheduledRoutes.estimated)} (${details.yearToDate})`,
    `End-of-year pace (estimated): ${formatPlainNumber(model.projectedAnnualScheduledRoutes.total)}${star(model.projectedAnnualScheduledRoutes.total !== null && model.yearToDateScheduledRoutes.estimated)} (${details.projected})`,
    '',
    'Average daily ridership, scheduled bus. Holidays are left out.',
    dayTypeLine('weekday', 'Weekday'),
    dayTypeLine('saturday', 'Saturday'),
    dayTypeLine('sunday', 'Sunday'),
    '',
    'Specialized Transit (reported separately, not included in any total above)',
    `${monthName} ridership: ${formatPlainNumber(model.specialized.month.total)} (${specialized.month})`,
    `Ridership so far this year: ${formatPlainNumber(model.specialized.yearToDate.total)} (${specialized.yearToDate})`,
    '',
    ...(notes.length > 0 ? [...notes, ''] : []),
    `Missing reports${model.estimatedDays.length > 0 ? ' without an estimate' : ''} are excluded, not counted as zero.`,
    'Ridership counts trips taken, not unique people.',
  ].join('\n');
}
