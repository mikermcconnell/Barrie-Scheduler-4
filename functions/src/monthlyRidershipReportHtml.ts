import sharp from 'sharp';
import type {
  MonthlyRidershipComparison,
  MonthlyRidershipDayMix,
  MonthlyRidershipEstimatedDay,
  MonthlyRidershipReportModel,
  MonthlyRidershipServiceKey,
  MonthlyRidershipServiceSummary,
} from '../../utils/ridership-trends/monthlyReport';

export const MONTHLY_RIDERSHIP_LOGO_CID = 'barrie-transit-logo';
export const MONTHLY_RIDERSHIP_CHANGE_CHART_CID = 'monthly-ridership-change-chart';
export const MONTHLY_RIDERSHIP_TREND_CHART_CID = 'monthly-ridership-trend-chart';

export interface MonthlyRidershipChartImage {
  cid: string;
  filename: string;
  png: Buffer;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const BRAND = '#044C7C';
const SKY = '#74CCEA';
const LAST_YEAR = '#6B7C93';
const INK = '#0F172A';
const INK2 = '#334155';
const MUTED = '#556477';
const GRID = '#E2E8F0';
const LINE = '#DCE5EC';
const TINT = '#EAF6FC';
const TINT_LINE = '#BFE6F5';
const UP = '#15803D';
const DOWN = '#B91C1C';
const WARNING = '#854D0E';
// Outlook on the desktop can fall back to Times New Roman when the first font is unknown to it.
const FONT = "'Segoe UI',Arial,Helvetica,sans-serif";
const SVG_FONT = 'Arial, Helvetica, sans-serif';
// Charts are drawn at twice their display size so they stay sharp on high-density screens.
const SCALE = 2;
const CHART_WIDTH = 560;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatNumber(value: number | null): string {
  return value === null ? '&mdash;' : Math.round(value).toLocaleString('en-CA');
}

function formatPlainNumber(value: number | null): string {
  return value === null ? 'not yet available' : Math.round(value).toLocaleString('en-CA');
}

function formatRate(value: number | null): string {
  return value === null ? '&mdash;' : value.toFixed(1);
}

function signedPercent(change: number, html = true): string {
  const percent = Math.abs(change * 100).toFixed(1);
  if (percent === '0.0') return '0.0%';
  return `${change > 0 ? '+' : html ? '&minus;' : '-'}${percent}%`;
}

function arrow(change: number): string {
  if (Math.abs(change) < 0.0005) return '';
  return change > 0 ? '&#9650;&nbsp;' : '&#9660;&nbsp;';
}

function changeColour(change: number): string {
  if (Math.abs(change) < 0.0005) return INK2;
  return change > 0 ? UP : DOWN;
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

function serviceLabel(model: MonthlyRidershipReportModel, key: MonthlyRidershipServiceKey): string {
  return model.services.find(service => service.key === key)?.label ?? key;
}

function serviceList(model: MonthlyRidershipReportModel, keys: MonthlyRidershipServiceKey[]): string {
  const labels = keys.map(key => serviceLabel(model, key));
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

/** Names exactly which services a row covers: `All Services` only when that is true. */
function scopeLabel(model: MonthlyRidershipReportModel, keys: MonthlyRidershipServiceKey[]): string {
  return keys.length === model.services.length
    ? 'All Services'
    : keys.map(key => serviceLabel(model, key)).join(' + ');
}

function missingServices(model: MonthlyRidershipReportModel): MonthlyRidershipServiceKey[] {
  return model.services.filter(service => service.month.current === null).map(service => service.key);
}

function hasUnfilledDays(model: MonthlyRidershipReportModel): boolean {
  return model.services.some(service => service.month.coverage !== null && !service.month.coverage.complete && !service.month.estimated);
}

function changeText(change: number | null): string {
  if (change === null) return `<span style="color:${MUTED};">&mdash;</span>`;
  return `<span style="color:${changeColour(change)};font-weight:700;white-space:nowrap;">${arrow(change)}${signedPercent(change)}</span>`;
}

function coverageText(model: MonthlyRidershipReportModel, source: 'scheduledRoutes' | 'onDemand'): string {
  const coverage = model.coverage[source];
  if (coverage.complete) return `all ${coverage.expectedDays} days reported`;
  if (coverage.observedDays === 0) return 'no days reported';
  return `${coverage.observedDays} of ${coverage.expectedDays} days reported`;
}

function estimateMark(size = 13): string {
  return `<span style="font-size:${size}px;font-weight:700;color:${MUTED};">*</span>`;
}

const ESTIMATE_BASIS_LABELS: Record<MonthlyRidershipEstimatedDay['basis'], string> = {
  weekday: 'weekday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

/** The asterisk footnote: one line per estimated date, then what the mark means. */
function reportFootnotes(model: MonthlyRidershipReportModel): string[] {
  const monthName = MONTH_NAMES[model.month - 1];
  const dayCount = (count: number) => `${count} estimated ${count === 1 ? 'day' : 'days'}`;
  const notes = [...new Set(model.estimates.days.map(day => day.date))].map(date => {
    const days = model.estimates.days.filter(day => day.date === date);
    const holiday = days[0].holiday ? ` (${days[0].holiday})` : '';
    const figures = days.map(day => {
      const service = model.services.find(entry => entry.key === day.service);
      const share = service?.month.current ? ` (${((day.riders / service.month.current) * 100).toFixed(1)}% of its total)` : '';
      return `${service?.label ?? day.service} ${formatPlainNumber(day.riders)} riders${share}`;
    });
    return `* ${monthName} ${Number.parseInt(date.slice(8), 10)}${holiday} had no report, so it is estimated from the average ${monthName} ${ESTIMATE_BASIS_LABELS[days[0].basis]}: ${figures.join(', ')}.`;
  });
  if (model.estimates.earlierThisYearDays > 0 && !model.totalYearToDate.withheldForBasis) {
    notes.push(`* Year to date includes ${dayCount(model.estimates.earlierThisYearDays)} from earlier months.`);
  }
  if (model.estimates.priorYearDays > 0) {
    notes.push(`Last year's figures include ${dayCount(model.estimates.priorYearDays)}.`);
  }
  if (model.estimates.days.length > 0) {
    const usesRate = model.services.some(service => service.month.estimated && service.ridersPerServiceHour.current !== null);
    notes.push(`Figures marked * include estimates.${usesRate ? ' Riders per service hour uses the estimated totals.' : ''} Average weekday riders uses reported days only. Real counts replace estimates in later reports if the files arrive.`);
  }
  for (const day of model.noServiceDays) {
    notes.push(`No service on ${monthName} ${Number.parseInt(day.date.slice(8), 10)} (${day.name}).`);
  }
  return notes;
}

// ---------- Summary ----------

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];

function dayMixChange(type: string, difference: number): string {
  const count = Math.abs(difference);
  const word = NUMBER_WORDS[count] ?? String(count);
  return `${word} ${difference > 0 ? 'more' : 'fewer'} ${type}${count === 1 ? '' : 's'}`;
}

/** Names the calendar difference between the two years, because it moves monthly totals. */
function dayMixSentence(model: MonthlyRidershipReportModel): string | null {
  const types: Array<[keyof MonthlyRidershipDayMix, string]> = [['weekday', 'weekday'], ['saturday', 'Saturday'], ['sunday', 'Sunday']];
  const parts = types.flatMap(([key, label]) => {
    const difference = model.dayMix.current[key] - model.dayMix.priorYear[key];
    return difference === 0 ? [] : [dayMixChange(label, difference)];
  });
  if (parts.length === 0) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `${MONTH_NAMES[model.month - 1]} ${model.reportYear} had ${list}.`;
}

function movementSentence(subject: string, change: number, comparedWith?: string): string {
  const percent = Math.abs(change * 100).toFixed(1);
  const suffix = comparedWith ? ` from ${comparedWith}` : '';
  if (percent === '0.0') return `${subject} held steady${suffix}.`;
  return `${subject} ${change > 0 ? 'rose' : 'fell'} ${percent}%${suffix}.`;
}

/** Conventional plus On Demand weekday riders: the PDF comparison when there is one, otherwise the two services added. */
function combinedWeekday(model: MonthlyRidershipReportModel): MonthlyRidershipComparison | null {
  if (model.combinedWeekdayAverage) return model.combinedWeekdayAverage;
  const conventional = model.services.find(service => service.key === 'conventional')?.weekdayAverage;
  const onDemand = model.services.find(service => service.key === 'onDemand')?.weekdayAverage;
  if (!conventional || !onDemand || conventional.current === null || onDemand.current === null) return null;
  const current = conventional.current + onDemand.current;
  const priorYear = conventional.priorYear === null || onDemand.priorYear === null ? null : conventional.priorYear + onDemand.priorYear;
  const comparable = conventional.change !== null && onDemand.change !== null && priorYear !== null && priorYear > 0;
  return { current, priorYear, change: comparable ? (current / priorYear) - 1 : null };
}

/** One plain sentence built from the model by fixed rules. It also fills the inbox preview. */
export function buildMonthlyRidershipSummary(model: MonthlyRidershipReportModel): string {
  const label = `${MONTH_NAMES[model.month - 1]} ${model.reportYear}`;
  if (model.total.current === null) return `No ridership is reported yet for ${label}.`;
  const sentences: string[] = [];
  if (hasUnfilledDays(model)) sentences.push(`Some ${label} reports are missing, so these figures are partial.`);
  if (model.total.change !== null) {
    sentences.push(movementSentence('Riders', model.total.change, `${MONTH_NAMES[model.month - 1]} ${model.reportYear - 1}`));
    const mix = dayMixSentence(model);
    if (mix) sentences.push(mix);
  }
  const weekdayChange = combinedWeekday(model)?.change ?? null;
  if (weekdayChange !== null) sentences.push(movementSentence('Average weekday riders', weekdayChange));
  const weekdayRow = model.dayTypeAverages.rows.find(row => row.basis === 'weekday');
  if (weekdayRow) sentences.push(yearAverageSentence(weekdayRow.change, model.reportYear));
  if (sentences.length === 0) sentences.push(`Riders reported for ${label} are below.`);
  return sentences.join(' ');
}

function yearAverageSentence(change: number, year: number): string {
  const percent = Math.abs(change * 100).toFixed(1);
  if (percent === '0.0') return `Weekday bus riders matched the ${year} weekday average.`;
  return `Weekday bus riders were ${percent}% ${change > 0 ? 'above' : 'below'} the ${year} weekday average.`;
}

const DAY_TYPE_LABELS: Record<MonthlyRidershipEstimatedDay['basis'], string> = {
  weekday: 'Weekday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

function yearAverageRange(model: MonthlyRidershipReportModel): string {
  const first = model.dayTypeAverages.firstMonth;
  const firstMonth = first ? Number.parseInt(first.slice(5, 7), 10) : 1;
  return firstMonth === model.month
    ? MONTH_NAMES[model.month - 1]
    : `${MONTH_NAMES[firstMonth - 1]} to ${MONTH_NAMES[model.month - 1]}`;
}

// ---------- Chart SVGs (rendered to PNG for email clients) ----------

/** One bar would only repeat the headline change. */
function hasChangeChart(model: MonthlyRidershipReportModel): boolean {
  return changeChartRows(model).length >= 2;
}

function changeChartRows(model: MonthlyRidershipReportModel): Array<{ label: string; change: number; total: boolean }> {
  // Only rows with a comparison are drawn.
  const serviceRows = model.services.flatMap(service => (
    service.month.change === null ? [] : [{ label: service.label, change: service.month.change, total: false }]
  ));
  return model.total.change === null
    ? serviceRows
    : [...serviceRows, { label: 'All Services', change: model.total.change, total: true }];
}

export function buildMonthlyRidershipChangeChartSvg(model: MonthlyRidershipReportModel): string {
  const rows = changeChartRows(model);
  const serviceRowCount = rows.filter(row => !row.total).length;
  const width = CHART_WIDTH;
  const labelWidth = 150;
  const rowHeight = 44;
  const top = 6;
  const height = top + rowHeight * rows.length + 34;
  const base = height - 30;
  const changes = rows.map(row => row.change * 100);
  // Leave room beyond each bar end for its value label.
  const low = Math.min(-10, Math.floor((Math.min(0, ...changes) - 14) / 10) * 10);
  const high = Math.max(20, Math.ceil((Math.max(0, ...changes) + 14) / 10) * 10);
  const tickStep = high - low > 60 ? 20 : 10;
  const plotWidth = width - labelWidth - 20;
  const x = (value: number) => labelWidth + ((value - low) / (high - low)) * plotWidth;
  const parts: string[] = [];
  for (let tick = low; tick <= high; tick += 10) {
    if (tick % tickStep !== 0) continue;
    parts.push(`<line x1="${x(tick)}" y1="${top}" x2="${x(tick)}" y2="${base}" stroke="${GRID}" stroke-width="1"/>`);
    parts.push(`<text x="${x(tick)}" y="${height - 8}" font-size="14" fill="${MUTED}" text-anchor="middle">${tick === 0 ? '0%' : `${tick > 0 ? '+' : '&#8722;'}${Math.abs(tick)}%`}</text>`);
  }
  if (serviceRowCount > 0 && rows.length > serviceRowCount) {
    const separatorY = top + serviceRowCount * rowHeight;
    parts.push(`<line x1="0" y1="${separatorY}" x2="${width}" y2="${separatorY}" stroke="${LINE}" stroke-width="1"/>`);
  }
  rows.forEach((row, index) => {
    const cy = top + (index * rowHeight) + (rowHeight / 2);
    parts.push(`<text x="${labelWidth - 12}" y="${cy + 5}" font-size="15" font-weight="${row.total ? 700 : 400}" fill="${INK}" text-anchor="end">${escapeHtml(row.label)}</text>`);
    const value = row.change * 100;
    const [x0, x1] = [x(0), x(value)].sort((a, b) => a - b);
    const colour = changeColour(row.change);
    const barHeight = row.total ? 22 : 18;
    parts.push(`<rect x="${x0}" y="${cy - (barHeight / 2)}" width="${Math.max(x1 - x0, 2)}" height="${barHeight}" fill="${colour}"/>`);
    const label = `${value >= 0 ? '&#9650;' : '&#9660;'} ${signedPercent(row.change).replace('&minus;', '&#8722;')}`;
    parts.push(value >= 0
      ? `<text x="${x1 + 8}" y="${cy + 5}" font-size="15" font-weight="700" fill="${colour}">${label}</text>`
      : `<text x="${x0 - 8}" y="${cy + 5}" font-size="15" font-weight="700" fill="${colour}" text-anchor="end">${label}</text>`);
  });
  parts.push(`<line x1="${x(0)}" y1="${top}" x2="${x(0)}" y2="${base}" stroke="${INK2}" stroke-width="1.5"/>`);
  return svgDocument(width, height, parts.join('\n'));
}

function changeChartHeight(model: MonthlyRidershipReportModel): number {
  return 6 + 44 * changeChartRows(model).length + 34;
}

const TREND_CHART_HEIGHT = 300;

export function buildMonthlyRidershipTrendChartSvg(model: MonthlyRidershipReportModel): string {
  const width = CHART_WIDTH;
  const height = TREND_CHART_HEIGHT;
  const margin = { left: 50, right: 104, top: 16, bottom: 34 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const values = [...model.trend.current, ...model.trend.priorYear].filter((value): value is number => value !== null);
  const parts: string[] = [];
  if (values.length === 0) {
    parts.push(`<text x="${width / 2}" y="${height / 2}" font-size="15" fill="${MUTED}" text-anchor="middle">Not enough history yet</text>`);
    return svgDocument(width, height, parts.join('\n'));
  }
  const step = niceStep((Math.max(...values) - Math.min(...values)) / 3 || Math.max(...values) / 3 || 1);
  const low = Math.floor((Math.min(...values) * 0.95) / step) * step;
  const high = Math.ceil(Math.max(...values) / step) * step;
  const count = model.trend.months.length;
  const xs = model.trend.months.map((_, index) => margin.left + ((index * plotWidth) / Math.max(count - 1, 1)));
  const y = (value: number) => margin.top + (((high - value) / (high - low || 1)) * plotHeight);
  for (let tick = low; tick <= high + (step / 2); tick += step) {
    parts.push(`<line x1="${margin.left}" y1="${y(tick)}" x2="${width - margin.right}" y2="${y(tick)}" stroke="${GRID}" stroke-width="1"/>`);
    parts.push(`<text x="${margin.left - 8}" y="${y(tick) + 5}" font-size="15" fill="${MUTED}" text-anchor="end">${escapeHtml(formatAxisValue(tick))}</text>`);
  }
  model.trend.months.forEach((key, index) => {
    if (index % 3 !== 0) return;
    const [year, month] = key.split('-').map(Number);
    const label = `${MONTH_NAMES[month - 1]}${index === 0 || month === 1 ? ` &#8217;${String(year).slice(2)}` : ''}`;
    parts.push(`<text x="${xs[index]}" y="${height - 9}" font-size="15" fill="${MUTED}" text-anchor="middle">${label}</text>`);
  });
  const segments = (series: Array<number | null>): number[][] => {
    const result: number[][] = [[]];
    series.forEach((value, index) => {
      if (value === null) {
        if (result.at(-1)?.length) result.push([]);
        return;
      }
      result.at(-1)?.push(index);
    });
    return result.filter(indexes => indexes.length > 0);
  };
  const line = (series: Array<number | null>, attributes: string, colour: string) => {
    for (const indexes of segments(series)) {
      const [first] = indexes;
      if (indexes.length === 1) {
        parts.push(`<circle cx="${xs[first]}" cy="${y(series[first] ?? 0)}" r="3" fill="${colour}"/>`);
        continue;
      }
      const points = indexes.map(index => `${xs[index].toFixed(1)},${y(series[index] ?? 0).toFixed(1)}`).join(' ');
      parts.push(`<polyline points="${points}" fill="none" stroke="${colour}" stroke-linejoin="round" ${attributes}/>`);
    }
  };
  line(model.trend.priorYear, 'stroke-width="2.5" stroke-dasharray="6 5"', LAST_YEAR);
  line(model.trend.current, 'stroke-width="3.5"', BRAND);
  const partialIndex = model.trend.partialOnDemandMonth ? model.trend.months.indexOf(model.trend.partialOnDemandMonth) : -1;
  const partialValue = partialIndex >= 0 ? model.trend.current[partialIndex] : null;
  if (partialValue !== null) {
    parts.push(`<circle cx="${xs[partialIndex]}" cy="${y(partialValue)}" r="5" fill="#FFFFFF" stroke="${BRAND}" stroke-width="2.5"/>`);
  }
  const lastCurrent = model.trend.current.at(-1) ?? null;
  const lastPrior = model.trend.priorYear.at(-1) ?? null;
  const labelX = xs[count - 1] + 11;
  if (lastCurrent !== null) {
    parts.push(`<circle cx="${xs[count - 1]}" cy="${y(lastCurrent)}" r="6.5" fill="${BRAND}" stroke="#FFFFFF" stroke-width="2"/>`);
  }
  // Each label sits on the side where its own line ends, and the two labels never overlap.
  const endLabel = (value: number, anchor: number, name: string, colour: string, upper: boolean) => {
    const offset = upper ? -14 : 8;
    const top = Math.min(Math.max(anchor + offset, 14), height - 21);
    parts.push(`<text x="${labelX}" y="${top}" font-size="15" font-weight="700" fill="${colour}">${Math.round(value).toLocaleString('en-CA')}</text>`);
    parts.push(`<text x="${labelX}" y="${top + 17}" font-size="14" fill="${colour}">${name}</text>`);
  };
  if (lastCurrent !== null && lastPrior !== null) {
    const priorAbove = lastPrior >= lastCurrent;
    const upperAnchor = y(priorAbove ? lastPrior : lastCurrent);
    const lowerAnchor = Math.max(y(priorAbove ? lastCurrent : lastPrior), upperAnchor + 13);
    endLabel(lastPrior, priorAbove ? upperAnchor : lowerAnchor, 'Year Before', INK2, priorAbove);
    endLabel(lastCurrent, priorAbove ? lowerAnchor : upperAnchor, 'This Year', BRAND, !priorAbove);
  } else if (lastCurrent !== null) {
    endLabel(lastCurrent, y(lastCurrent), 'This Year', BRAND, true);
  } else if (lastPrior !== null) {
    endLabel(lastPrior, y(lastPrior), 'Year Before', INK2, true);
  }
  return svgDocument(width, height, parts.join('\n'));
}

function svgDocument(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * SCALE}" height="${height * SCALE}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF"/>
  <g font-family="${SVG_FONT}">${body}</g>
</svg>`;
}

function niceStep(raw: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

function formatAxisValue(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return Math.round(value).toString();
}

async function svgToPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
}

export async function renderMonthlyRidershipCharts(model: MonthlyRidershipReportModel): Promise<MonthlyRidershipChartImage[]> {
  const images: Array<{ cid: string; filename: string; svg: string }> = [
    ...(hasChangeChart(model)
      ? [{ cid: MONTHLY_RIDERSHIP_CHANGE_CHART_CID, filename: `ridership-change-${model.reportMonth}.png`, svg: buildMonthlyRidershipChangeChartSvg(model) }]
      : []),
    { cid: MONTHLY_RIDERSHIP_TREND_CHART_CID, filename: `ridership-trend-${model.reportMonth}.png`, svg: buildMonthlyRidershipTrendChartSvg(model) },
  ];
  return Promise.all(images.map(async image => ({ cid: image.cid, filename: image.filename, png: await svgToPng(image.svg) })));
}

// ---------- Email HTML ----------
// Outlook on the desktop ignores padding on div tags, calc(), border-radius and negative margins,
// and does not inherit the body font. Spacing therefore sits on table cells and every text style names the font.

function text(size: number, colour = INK, weight = 400, lineHeight = Math.round(size * 1.4)): string {
  return `font-family:${FONT};font-size:${size}px;line-height:${lineHeight}px;color:${colour};font-weight:${weight};`;
}

function section(title: string, subtitle: string, body: string): string {
  return `<tr><td class="pad" style="padding:26px 28px 0;">
    <h2 style="margin:0${subtitle ? '' : ' 0 12px'};${text(18, BRAND, 700, 24)}">${escapeHtml(title)}</h2>
    ${subtitle ? `<p style="margin:3px 0 12px;${text(13, MUTED, 400, 19)}">${subtitle}</p>` : ''}
    ${body}
  </td></tr>`;
}

function chartImage(cid: string, alt: string, height: number): string {
  return `<img class="chart-image" src="cid:${escapeHtml(cid)}" width="${CHART_WIDTH}" height="${height}" alt="${escapeHtml(alt)}" style="display:block;width:${CHART_WIDTH}px;max-width:100%;height:auto;border:0;" />`;
}

function dataTableOpen(): string {
  return '<table class="dt" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">';
}

function headerCell(content: string, align = 'right'): string {
  return `<th scope="col" align="${align}" style="padding:7px 6px;border-bottom:2px solid ${BRAND};${text(12, INK2, 700, 16)}">${content}</th>`;
}

function rowHeader(label: string, background?: string): string {
  return `<th scope="row" align="left" style="padding:10px 6px;border-bottom:1px solid ${LINE};${background ? `background:${background};` : ''}${text(14, INK, 700, 19)}">${escapeHtml(label)}</th>`;
}

function valueCell(content: string, options: { weight?: number; colour?: string; background?: string } = {}): string {
  return `<td align="right" style="padding:10px 6px;border-bottom:1px solid ${LINE};${options.background ? `background:${options.background};` : ''}${text(14, options.colour ?? INK, options.weight ?? 400, 19)}">${content}</td>`;
}

function combinedPriorYearNote(model: MonthlyRidershipReportModel): string {
  return `The ${MONTH_NAMES[model.month - 1]} ${model.reportYear - 1} total included Transit ON Demand with Conventional, so the two are compared together.`;
}

function hasEfficiencyData(service: MonthlyRidershipServiceSummary): boolean {
  return service.ridersPerServiceHour.current !== null || service.weekdayAverage.current !== null;
}

function partialDaysText(service: MonthlyRidershipServiceSummary): string | null {
  const coverage = service.month.coverage;
  if (!coverage || coverage.complete || service.month.estimated) return null;
  return coverage.observedDays === 0 ? 'No days reported' : `${coverage.observedDays} of ${coverage.expectedDays} days reported`;
}

function hasYearToDate(model: MonthlyRidershipReportModel): boolean {
  return model.totalYearToDate.current !== null || model.services.some(service => service.yearToDate.current !== null);
}

/** Last-year columns appear only when at least one row has a last-year figure. */
function yearToDateHasPriorYear(model: MonthlyRidershipReportModel): boolean {
  return model.totalYearToDate.priorYear !== null || model.services.some(service => (
    service.yearToDate.current !== null && service.yearToDate.priorYear !== null
  ));
}

function yearToDateTable(model: MonthlyRidershipReportModel): string {
  const total = model.totalYearToDate;
  const serviceRows = model.services.filter(service => service.yearToDate.current !== null);
  // A one-service total repeats that service's own row.
  const showTotal = total.current !== null && !(total.comparedServices.length === 1 && serviceRows.length === 1);
  const showPrior = yearToDateHasPriorYear(model);
  const priorCells = (metric: MonthlyRidershipComparison, background?: string) => !showPrior ? '' : `
    ${valueCell(metric.priorYear === null ? '' : formatNumber(metric.priorYear), { colour: INK2, background })}
    ${valueCell(metric.change === null ? '' : changeText(metric.change), { background })}`;
  const rows = serviceRows.map(service => `<tr>
    ${rowHeader(service.label)}
    ${valueCell(`${formatNumber(service.yearToDate.current)}${service.yearToDate.estimated ? estimateMark(11) : ''}`, { weight: 700 })}
    ${priorCells(service.yearToDate)}
  </tr>`).join('');
  const totalRow = !showTotal ? '' : `<tr>
    ${rowHeader(scopeLabel(model, total.comparedServices), TINT)}
    ${valueCell(`${formatNumber(total.current)}${total.estimated ? estimateMark(11) : ''}`, { weight: 700, background: TINT })}
    ${priorCells(total, TINT)}
  </tr>`;
  return `${dataTableOpen()}
    <tr>${headerCell('Service', 'left')}${headerCell(String(model.reportYear))}${showPrior ? `${headerCell(String(model.reportYear - 1))}${headerCell('Change')}` : ''}</tr>
    ${rows}${totalRow}
  </table>`;
}

function dayTypeAverageTable(model: MonthlyRidershipReportModel): string {
  const monthName = MONTH_NAMES[model.month - 1];
  const rows = model.dayTypeAverages.rows.map(row => `<tr>
    ${rowHeader(DAY_TYPE_LABELS[row.basis])}
    ${valueCell(formatNumber(row.current), { weight: 700 })}
    ${valueCell(formatNumber(row.yearAverage), { colour: INK2 })}
    ${valueCell(changeText(row.change))}
  </tr>`).join('');
  return `${dataTableOpen()}
    <tr>${headerCell('Day Type', 'left')}${headerCell(escapeHtml(monthName))}${headerCell(`${model.reportYear} Average`)}${headerCell('Change')}</tr>
    ${rows}
  </table>`;
}

function efficiencyValue(metric: MonthlyRidershipComparison, format: (value: number | null) => string, background?: string): string {
  if (metric.current === null) return valueCell('', { background });
  const change = metric.change === null
    ? ''
    : `<br /><span style="${text(12, MUTED, 400, 16)}">${changeText(metric.change)} <span style="white-space:nowrap;">was ${format(metric.priorYear)}</span></span>`;
  return valueCell(`<b>${format(metric.current)}</b>${change}`, { background });
}

function efficiencyTable(model: MonthlyRidershipReportModel): string {
  const emptyMetric: MonthlyRidershipComparison = { current: null, priorYear: null, change: null };
  const weekdayTotal = combinedWeekday(model);
  const reportedBoth = model.total.reportedServices.length === 2
    && model.total.reportedServices.includes('conventional')
    && model.total.reportedServices.includes('onDemand');
  const entries = [
    ...model.services.filter(hasEfficiencyData).map(service => ({
      label: service.label,
      rate: service.ridersPerServiceHour as MonthlyRidershipComparison,
      weekday: service.weekdayAverage as MonthlyRidershipComparison,
      background: undefined as string | undefined,
    })),
    ...(weekdayTotal
      ? [{
        label: 'Conventional + Transit ON Demand',
        rate: reportedBoth ? model.totalRidersPerServiceHour : emptyMetric,
        weekday: weekdayTotal,
        background: TINT as string | undefined,
      }]
      : []),
  ];
  const showRate = entries.some(entry => entry.rate.current !== null);
  const showWeekday = entries.some(entry => entry.weekday.current !== null);
  const rows = entries.map(entry => `<tr>
    ${rowHeader(entry.label, entry.background)}
    ${showRate ? efficiencyValue(entry.rate, formatRate, entry.background) : ''}
    ${showWeekday ? efficiencyValue(entry.weekday, formatNumber, entry.background) : ''}
  </tr>`).join('');
  return `${dataTableOpen()}
    <tr>${headerCell('Service', 'left')}${showRate ? headerCell('Riders per Service Hour') : ''}${showWeekday ? headerCell('Average Weekday Riders') : ''}</tr>
    ${rows}
  </table>`;
}

function heroMetric(label: string, value: string, note: string, widthPercent: number): string {
  return `<td class="kpi" width="${widthPercent}%" valign="top" style="padding:12px 12px 0 0;border-top:1px solid ${TINT_LINE};">
    <div style="${text(13, BRAND, 700, 17)}">${label}</div>
    <div style="${text(22, INK, 700, 28)}">${value}</div>
    <div style="${text(12, INK2, 400, 17)}">${note}</div>
  </td>`;
}

function heroMetrics(model: MonthlyRidershipReportModel): string {
  const priorYear = model.reportYear - 1;
  const ytd = model.totalYearToDate;
  const weekday = combinedWeekday(model);
  const rate = model.totalRidersPerServiceHour;
  const usesScheduledHours = model.services.some(service => service.month.current !== null && service.serviceHours.currentSource === 'scheduled');
  const rateNote = [
    ...(rate.change !== null ? [`${changeText(rate.change)} vs ${formatRate(rate.priorYear)}`] : []),
    ...(usesScheduledHours ? ['Scheduled hours.'] : []),
  ].join(' ');
  const metrics: Array<[string, string, string]> = [
    ...(ytd.current === null ? [] : [['Year to Date', `${formatNumber(ytd.current)}${ytd.estimated ? estimateMark() : ''}`,
      ytd.change === null ? '' : `${changeText(ytd.change)} vs ${priorYear}`] as [string, string, string]]),
    ...(weekday === null ? [] : [['Average Weekday Riders', formatNumber(weekday.current), weekday.change === null
      ? 'Conventional + Transit ON Demand'
      : `${changeText(weekday.change)} vs ${formatNumber(weekday.priorYear)}`] as [string, string, string]]),
    ...(rate.current === null ? [] : [['Riders per Service Hour', `${formatRate(rate.current)}${model.total.estimated ? estimateMark(12) : ''}`, rateNote] as [string, string, string]]),
  ];
  if (metrics.length === 0) return '';
  const width = Math.floor(100 / metrics.length);
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
    ${metrics.map(([label, value, note]) => heroMetric(label, value, note, width)).join('')}
  </tr></table>`;
}

function heroScopeNote(model: MonthlyRidershipReportModel): string {
  if (model.total.current === null) return '';
  const notes: string[] = [];
  const missing = missingServices(model);
  if (missing.length > 0) {
    const verb = missing.length === 1 ? 'is' : 'are';
    const scope = model.total.change === null ? 'left out' : 'left out of both years';
    notes.push(`Includes ${escapeHtml(serviceList(model, model.total.reportedServices))}. <b>${escapeHtml(serviceList(model, missing))} ${verb} not yet reported</b> and ${verb} ${scope}.`);
  } else if (model.total.combinedPriorYear) {
    notes.push('Conventional and Transit ON Demand are compared together.');
  }
  if (model.total.change !== null && model.total.comparedServices.length < model.total.reportedServices.length) {
    notes.push(`Change covers ${escapeHtml(serviceList(model, model.total.comparedServices))} only.`);
  }
  return notes.join(' ');
}

function heroPartialNote(model: MonthlyRidershipReportModel): string {
  const partial = model.services.flatMap(service => {
    const days = partialDaysText(service);
    return days ? [`${service.label}: ${days.charAt(0).toLowerCase()}${days.slice(1)}`] : [];
  });
  if (partial.length === 0) return '';
  return `<div style="${text(13, WARNING, 700, 19)}">Partial month. ${escapeHtml(partial.join('; '))}.</div>`;
}

export function buildMonthlyRidershipReportHtml(input: {
  model: MonthlyRidershipReportModel;
  brandLogoCid?: string;
}): string {
  const { model } = input;
  const monthName = MONTH_NAMES[model.month - 1];
  const priorYear = model.reportYear - 1;
  const brand = input.brandLogoCid
    ? `<img class="logo" src="cid:${escapeHtml(input.brandLogoCid)}" width="150" alt="Barrie Transit" style="display:block;width:150px;height:auto;border:0;" />`
    : `<div style="${text(24, BRAND, 700, 28)}">Barrie Transit <span style="color:${SKY};">&gt;&gt;</span></div>`;
  const hasEstimates = model.estimates.days.length > 0;
  const summary = buildMonthlyRidershipSummary(model);
  const preheader = model.total.current === null ? summary : `${formatPlainNumber(model.total.current)} riders. ${summary}`;
  const partialCoverageNotice = !hasUnfilledDays(model) ? '' : `<tr><td class="pad" style="padding:0 28px 14px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#FFF7E6;border:1px solid #F4C56A;"><tr><td style="padding:12px 14px;">
      <div style="${text(14, WARNING, 700, 19)}">Some Days Are Missing</div>
      <div style="padding-top:4px;${text(12, WARNING, 400, 18)}">
        Conventional: ${escapeHtml(coverageText(model, 'scheduledRoutes'))}. Transit ON Demand: ${escapeHtml(coverageText(model, 'onDemand'))}.
        Missing days${hasEstimates ? ' without an estimate' : ''} are excluded from the totals; they are not counted as zero.
      </div>
    </td></tr></table>
  </td></tr>`;
  const footnotes = reportFootnotes(model)
    .map(note => `<p style="margin:0 0 6px;${text(12, INK2, 400, 18)}">${escapeHtml(note)}</p>`)
    .join('');
  const trendEstimateNote = model.trend.estimatedMonths.length > 0
    ? ` * ${model.trend.estimatedMonths.map(key => monthLabel(key)).join(', ')} includes estimated days.`
    : '';
  const trendPartialNote = model.trend.partialOnDemandMonth
    ? ` ${monthLabel(model.trend.partialOnDemandMonth)} has part of a month of Transit ON Demand${model.trend.months.includes(model.trend.partialOnDemandMonth) && model.trend.current[model.trend.months.indexOf(model.trend.partialOnDemandMonth)] !== null ? ' (open dot)' : ''}.`
    : '';
  const lastCurrent = model.trend.current.at(-1) ?? null;
  const lastPrior = model.trend.priorYear.at(-1) ?? null;
  const lastMonth = model.trend.months.at(-1) ?? model.reportMonth;
  const trendAlt = [
    'Conventional and Transit ON Demand riders per month for the last 13 months.',
    ...(lastCurrent === null ? [] : [`${monthLabel(lastMonth)}: ${formatPlainNumber(lastCurrent)}.`]),
    ...(lastPrior === null ? [] : [`${monthName} ${priorYear}: ${formatPlainNumber(lastPrior)}.`]),
  ].join(' ');
  const changeAlt = `Change in riders from last year. ${changeChartRows(model).map(row => `${row.label}: ${signedPercent(row.change, false)}`).join(', ')}.`;
  const heroTitle = missingServices(model).length > 0 && model.total.current !== null
    ? `${monthName} Ridership, Reported Services`
    : `Total ${monthName} Ridership`;
  const scopeNote = heroScopeNote(model);
  const sourceReportServices = model.services.filter(service => service.month.changeFromSourceReport).map(service => service.key);
  const sourceReportNote = sourceReportServices.length === 0
    ? ''
    : ` ${escapeHtml(serviceList(model, sourceReportServices))} change is from the ${escapeHtml(monthName)} source report.`;
  const totalComparedWith = model.total.priorYear === null
    ? `${monthName} ${priorYear}`
    : `${formatNumber(model.total.priorYear)} in ${monthName} ${priorYear}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>Barrie Transit Monthly Ridership - ${escapeHtml(monthName)} ${model.reportYear}</title>
  <style>
    :root { color-scheme: light; }
    @media only screen and (max-width:620px) {
      .outer { padding:0 !important; }
      .report-shell { width:100% !important; border-left:0 !important; border-right:0 !important; }
      .pad { padding-left:14px !important; padding-right:14px !important; }
      .kpi { display:block !important; width:100% !important; padding-right:0 !important; padding-bottom:10px !important; }
      .logo { width:112px !important; }
      .logo-cell { width:112px !important; }
      .chart-image { width:100% !important; height:auto !important; }
    }
    @media only screen and (max-width:350px) {
      .pad { padding-left:10px !important; padding-right:10px !important; }
      .dt th, .dt td { padding-left:3px !important; padding-right:3px !important; font-size:12px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#F2F5F7;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#F2F5F7;">
    <tr><td class="outer" align="center" style="padding:20px 10px;">
      <table role="presentation" class="report-shell" width="660" cellspacing="0" cellpadding="0" border="0" style="width:660px;background:#FFFFFF;border:1px solid ${LINE};border-top:5px solid ${BRAND};">
        <tr><td class="pad" style="padding:20px 28px 14px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            <td valign="middle">
              <div style="${text(13, BRAND, 700, 17)}">Monthly Ridership Report</div>
              <h1 style="margin:2px 0 0;${text(28, INK, 700, 34)}">${escapeHtml(monthName)} ${model.reportYear}</h1>
            </td>
            <td class="logo-cell" width="150" align="right" valign="middle">${brand}</td>
          </tr></table>
        </td></tr>

        ${partialCoverageNotice}

        <tr><td class="pad" style="padding:0 28px 16px;">
          <p style="margin:0;${text(16, INK, 400, 24)}">${escapeHtml(summary)}</p>
        </td></tr>

        <tr><td class="pad" style="padding:0 28px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${TINT};"><tr><td style="padding:16px 18px 14px;">
            <div style="${text(14, BRAND, 700, 19)}">${escapeHtml(heroTitle)}</div>
            <div style="${text(44, INK, 700, 52)}">${formatNumber(model.total.current)}${model.total.estimated ? estimateMark(16) : ''}</div>
            ${heroPartialNote(model)}
            ${model.total.change === null ? '' : `<div style="${text(15, INK2, 400, 21)}">${changeText(model.total.change)} vs ${totalComparedWith}</div>`}
            ${scopeNote ? `<div style="${text(12, INK2, 400, 18)}">${scopeNote}</div>` : ''}
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td height="12" style="height:12px;font-size:1px;line-height:12px;">&nbsp;</td></tr></table>
            ${heroMetrics(model)}
          </td></tr></table>
        </td></tr>

        ${hasYearToDate(model) ? section('Year to Date', `${model.month === 1 ? MONTH_NAMES[0] : `${MONTH_NAMES[0]} to ${MONTH_NAMES[model.month - 1]}`} ${model.reportYear}${yearToDateHasPriorYear(model) ? ` compared with ${priorYear}` : ''}`, yearToDateTable(model)) : ''}

        ${model.dayTypeAverages.rows.length > 0 ? section('Average Day', `Scheduled bus riders per service day in ${escapeHtml(monthName)}, compared with the ${model.reportYear} average for the same day type (${escapeHtml(yearAverageRange(model))}). Holidays are left out.`,
          dayTypeAverageTable(model)) : ''}

        ${hasChangeChart(model) ? section('Change From Last Year', `Percent change in riders, ${escapeHtml(monthName)} ${model.reportYear} vs ${escapeHtml(monthName)} ${priorYear}.${sourceReportNote}`,
          chartImage(MONTHLY_RIDERSHIP_CHANGE_CHART_CID, changeAlt, changeChartHeight(model))) : ''}

        ${section('13-Month Trend', `Conventional + Transit ON Demand riders per month. The dashed line shows the same months one year earlier.${trendPartialNote}${trendEstimateNote}`,
          chartImage(MONTHLY_RIDERSHIP_TREND_CHART_CID, trendAlt, TREND_CHART_HEIGHT))}

        ${model.services.some(hasEfficiencyData) ? section('Service Efficiency', '', efficiencyTable(model)) : ''}

        <tr><td class="pad" style="padding:22px 28px 24px;">
          ${footnotes}
          <p style="margin:0;${text(12, MUTED, 400, 18)}">Sources: Conventional - STREETS boardings; Transit ON Demand - completed trips; Specialized - monthly ridership report.
          Ridership counts trips taken, not unique people. Missing days${hasEstimates ? ' without an estimate' : ''} are excluded, not counted as zero.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function buildMonthlyRidershipReportText(model: MonthlyRidershipReportModel): string {
  const monthName = MONTH_NAMES[model.month - 1];
  const priorYear = model.reportYear - 1;
  const change = (value: number | null) => value === null ? '' : ` (${signedPercent(value, false)} vs ${monthName} ${priorYear})`;
  const serviceLines = model.services.map(service => {
    const riders = service.month.current === null
      ? 'not yet reported'
      : `${formatPlainNumber(service.month.current)}${service.month.estimated ? '*' : ''}${change(service.month.change)}`;
    return `${service.label}: ${riders}`;
  });
  const footnotes = reportFootnotes(model);
  const ytd = model.totalYearToDate;
  const weekday = combinedWeekday(model);
  const rate = model.totalRidersPerServiceHour;
  const missing = missingServices(model);
  return [
    `Barrie Transit Monthly Ridership - ${monthName} ${model.reportYear}`,
    '',
    buildMonthlyRidershipSummary(model),
    '',
    `Total ridership: ${formatPlainNumber(model.total.current)}${model.total.estimated ? '*' : ''}${change(model.total.change)}`,
    ...(missing.length > 0 && model.total.current !== null ? [`This total leaves out ${serviceList(model, missing)}, which ${missing.length === 1 ? 'is' : 'are'} not yet reported.`] : []),
    ...(ytd.current === null ? [] : [`Year to date: ${formatPlainNumber(ytd.current)}${ytd.estimated ? '*' : ''}${ytd.change === null ? '' : ` (${signedPercent(ytd.change, false)} vs ${priorYear})`}`]),
    ...(weekday === null ? [] : [`Average weekday riders: ${formatPlainNumber(weekday.current)}${change(weekday.change)}`]),
    ...(rate.current === null ? [] : [`Riders per service hour: ${rate.current.toFixed(1)}${model.total.estimated ? '*' : ''}${change(rate.change)}`]),
    '',
    ...serviceLines,
    '',
    ...(model.dayTypeAverages.rows.length === 0 ? [] : [
      `Average day, scheduled bus riders (${monthName} vs ${model.reportYear} average, ${yearAverageRange(model)}; holidays left out):`,
      ...model.dayTypeAverages.rows.map(row => `${DAY_TYPE_LABELS[row.basis]}: ${formatPlainNumber(row.current)} vs ${formatPlainNumber(row.yearAverage)} (${signedPercent(row.change, false)})`),
      '',
    ]),
    ...(model.total.combinedPriorYear ? [combinedPriorYearNote(model)] : []),
    ...(footnotes.length > 0 ? [...footnotes, ''] : []),
    `Missing reports${model.estimates.days.length > 0 ? ' without an estimate' : ''} are excluded, not counted as zero. Ridership counts trips taken, not unique people.`,
  ].join('\n');
}
