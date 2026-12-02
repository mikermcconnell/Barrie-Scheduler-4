import ExcelJS from 'exceljs';
import type { RouteRidershipHeatmap } from './performanceDataTypes';
import { getRouteColor, getRouteTextColor } from './config/routeColors';
import { heatmapCellRgb, heatmapTextColor } from './ridershipHeatmapColors';

export interface RidershipHeatmapExportInput {
    heatmap: RouteRidershipHeatmap;
    /** Stop rows to write, in display order. */
    stopIndices: number[];
    maxBoard: number;
    maxAlight: number;
    /** Included service dates (YYYY-MM-DD). */
    dates: string[];
    /** How the values were aggregated, e.g. "Totals for the period". */
    valuesLabel: string;
}

const TIME_ROW = 4;
const SUB_ROW = 5;
const FIRST_DATA_ROW = 6;

const argb = (hex: string): string => `FF${hex.replace('#', '').toUpperCase()}`;
const rgbToArgb = (rgb: number[]): string => `FF${rgb.map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const solid = (color: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: color } });
const line = (color: string, style: ExcelJS.BorderStyle = 'thin'): Partial<ExcelJS.Border> => ({ style, color: { argb: color } });

const NOT_SERVED_FILL: ExcelJS.Fill = {
    type: 'pattern', pattern: 'lightUp', fgColor: { argb: 'FFD1D5DB' }, bgColor: { argb: 'FFF3F4F6' },
};
const CHANNELS = [
    { letter: 'B', scale: 'green', text: 'FF15803D', header: 'FF16A34A', swatch: 'FF22C55E' },
    { letter: 'A', scale: 'purple', text: 'FF7C3AED', header: 'FF8B5CF6', swatch: 'FFA78BFA' },
] as const;
const GRAY_50 = 'FFF9FAFB';
const GRAY_100 = 'FFF3F4F6';
const CELL_BORDER: Partial<ExcelJS.Borders> = {
    top: line('FFE5E7EB'), bottom: line('FFE5E7EB'), left: line('FFE5E7EB'), right: line('FFE5E7EB'),
};
const CENTER: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle' };

function numberFormat(value: number, zero: string): string {
    if (value === 0) return `0;-0;${zero}`;
    return value % 1 === 0 ? '0' : '0.0';
}

export function buildRidershipHeatmapWorkbook(input: RidershipHeatmapExportInput): ExcelJS.Workbook {
    const { heatmap, stopIndices, maxBoard, maxAlight, dates, valuesLabel } = input;
    const { trips, stops, cells, routeId, direction } = heatmap;

    const workbook = new ExcelJS.Workbook();
    const sheetName = `Route ${routeId} ${direction}`.replace(/[[\]:*?/\\]/g, '-').slice(0, 31);
    const sheet = workbook.addWorksheet(sheetName, {
        views: [{ state: 'frozen', xSplit: 1, ySplit: SUB_ROW, showGridLines: false }],
        pageSetup: {
            orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
            printTitlesRow: `${TIME_ROW}:${SUB_ROW}`,
        },
    });

    const totalCol = 2 + trips.length * 2;
    const lastCol = totalCol + 1;
    const lastDataRow = FIRST_DATA_ROW + stopIndices.length - 1;
    const totalRow = lastDataRow + 1;

    sheet.getColumn(1).width = 46;
    for (let col = 2; col <= lastCol; col++) sheet.getColumn(col).width = col >= totalCol ? 8 : 6.5;

    // Title band in the route colour
    for (let col = 1; col <= lastCol; col++) sheet.getCell(1, col).fill = solid(argb(getRouteColor(routeId)));
    const title = sheet.getCell(1, 1);
    title.value = `Ridership Heatmap: Route ${routeId} ${direction}`;
    title.font = { name: 'Calibri', bold: true, size: 14, color: { argb: getRouteTextColor(routeId) === 'white' ? 'FFFFFFFF' : 'FF000000' } };
    title.alignment = { vertical: 'middle' };
    sheet.getRow(1).height = 26;

    const sortedDates = [...dates].sort();
    const first = sortedDates[0] ?? '';
    const last = sortedDates[sortedDates.length - 1] ?? '';
    const info = sheet.getCell(2, 1);
    info.value = `${first === last ? first : `${first} to ${last}`} · ${dates.length} day${dates.length === 1 ? '' : 's'} · ${trips.length} trips · ${valuesLabel}`;
    info.font = { name: 'Calibri', size: 10, color: { argb: 'FF6B7280' } };

    // Legend
    const legend: Array<{ label: string; fill?: ExcelJS.Fill; text?: string }> = [
        { label: 'Boardings (B)', fill: solid(CHANNELS[0].swatch) },
        { label: 'Alightings (A)', fill: solid(CHANNELS[1].swatch) },
        { label: 'Served (0 riders)', text: '—' },
        { label: 'Not served', fill: NOT_SERVED_FILL },
    ];
    legend.forEach((item, index) => {
        const swatch = sheet.getCell(3, 2 + index * 5);
        if (item.fill) swatch.fill = item.fill;
        if (item.text) swatch.value = item.text;
        swatch.font = { name: 'Calibri', size: 10, color: { argb: 'FF9CA3AF' } };
        swatch.alignment = CENTER;
        swatch.border = CELL_BORDER;
        const label = sheet.getCell(3, 3 + index * 5);
        label.value = item.label;
        label.font = { name: 'Calibri', size: 10, color: { argb: 'FF6B7280' } };
    });

    // Column headers
    const headerBorder = { bottom: line('FFD1D5DB') };
    const stopHeader = sheet.getCell(SUB_ROW, 1);
    stopHeader.value = 'Stop';
    stopHeader.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FF6B7280' } };
    stopHeader.border = headerBorder;
    [...trips.map(t => t.terminalDepartureTime), 'Total'].forEach((label, index) => {
        const col = 2 + index * 2;
        const isTotal = index === trips.length;
        sheet.mergeCells(TIME_ROW, col, TIME_ROW, col + 1);
        const time = sheet.getCell(TIME_ROW, col);
        time.value = label;
        time.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FF4B5563' } };
        time.alignment = CENTER;
        time.border = headerBorder;
        if (isTotal) time.fill = solid(GRAY_50);
        CHANNELS.forEach((channel, offset) => {
            const cell = sheet.getCell(SUB_ROW, col + offset);
            cell.value = channel.letter;
            cell.font = { name: 'Calibri', bold: true, size: 9, color: { argb: channel.header } };
            cell.alignment = CENTER;
            cell.border = headerBorder;
            if (isTotal) cell.fill = solid(GRAY_50);
        });
    });

    const writeTotal = (row: number, col: number, formula: string, rawResult: number, color: string, fill: string) => {
        const result = Math.round(rawResult * 10) / 10;
        const cell = sheet.getCell(row, col);
        cell.value = { formula, result };
        cell.numFmt = numberFormat(result, '0');
        cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: color } };
        cell.fill = solid(fill);
        cell.alignment = CENTER;
        cell.border = row === totalRow ? { ...CELL_BORDER, top: line('FF9CA3AF') } : CELL_BORDER;
    };

    const colSums = new Array<number>(trips.length * 2).fill(0);
    const lastTripCol = sheet.getColumn(totalCol - 1).letter;

    stopIndices.forEach((si, visIdx) => {
        const row = FIRST_DATA_ROW + visIdx;
        const stop = stops[si];
        const stripe = visIdx % 2 === 0 ? 'FFFFFFFF' : GRAY_50;
        sheet.getRow(row).height = 20;

        const name = sheet.getCell(row, 1);
        name.value = stop.stopId ? `${stop.stopName} (${stop.stopId})` : stop.stopName;
        name.font = { name: 'Calibri', bold: stop.isTimepoint, size: 10, color: { argb: stop.isTimepoint ? 'FF1F2937' : 'FF6B7280' } };
        name.fill = solid(stripe);
        name.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
        name.border = {
            bottom: line('FFE5E7EB'),
            ...(stop.isTimepoint ? { left: line('FF22D3EE', 'thick') } : {}),
        };

        const rowSums = [0, 0];
        trips.forEach((_, ti) => {
            const pair = cells[si]?.[ti];
            CHANNELS.forEach((channel, offset) => {
                const cell = sheet.getCell(row, 2 + ti * 2 + offset);
                cell.border = CELL_BORDER;
                cell.alignment = CENTER;
                if (pair === null) {
                    cell.fill = NOT_SERVED_FILL;
                    return;
                }
                const value = pair?.[offset] ?? 0;
                const max = offset === 0 ? maxBoard : maxAlight;
                cell.value = value;
                cell.numFmt = numberFormat(value, '"—"');
                cell.fill = solid(rgbToArgb(heatmapCellRgb(value, max, channel.scale)));
                cell.font = { name: 'Calibri', size: 10, color: { argb: value === 0 ? 'FFD1D5DB' : argb(heatmapTextColor(value, max)) } };
                rowSums[offset] += value;
                colSums[ti * 2 + offset] += value;
            });
        });

        CHANNELS.forEach((channel, offset) => writeTotal(
            row, totalCol + offset,
            `SUMIF($B$${SUB_ROW}:$${lastTripCol}$${SUB_ROW},"${channel.letter}",$B${row}:$${lastTripCol}${row})`,
            rowSums[offset], channel.text, stripe,
        ));
    });

    const totalLabel = sheet.getCell(totalRow, 1);
    totalLabel.value = 'Total';
    totalLabel.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FF374151' } };
    totalLabel.fill = solid(GRAY_50);
    totalLabel.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    totalLabel.border = { top: line('FF9CA3AF') };
    sheet.getRow(totalRow).height = 20;

    const grandTotals = [0, 0];
    colSums.forEach((sum, index) => { grandTotals[index % 2] += sum; });
    [...colSums, ...grandTotals].forEach((sum, index) => {
        const col = 2 + index;
        const letter = sheet.getColumn(col).letter;
        writeTotal(
            totalRow, col,
            // With no stop rows, a SUM range would point back at this cell.
            stopIndices.length > 0 ? `SUM(${letter}${FIRST_DATA_ROW}:${letter}${lastDataRow})` : '0',
            sum, CHANNELS[index % 2].text, col >= totalCol ? GRAY_100 : GRAY_50,
        );
    });

    return workbook;
}

export async function exportRidershipHeatmap(input: RidershipHeatmapExportInput): Promise<void> {
    const buffer = await buildRidershipHeatmapWorkbook(input).xlsx.writeBuffer();
    const sortedDates = [...input.dates].sort();
    const slug = `${input.heatmap.routeId}_${input.heatmap.direction}`.replace(/[^a-z0-9]+/gi, '_');
    const url = URL.createObjectURL(new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ridership_heatmap_route_${slug}_${sortedDates[0]}_${sortedDates[sortedDates.length - 1]}.xlsx`;
    anchor.click();
    URL.revokeObjectURL(url);
}
