import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildRidershipHeatmapWorkbook } from '../utils/ridershipHeatmapExport';
import type { RouteRidershipHeatmap } from '../utils/performanceDataTypes';

const heatmap = {
    routeId: '10', routeName: 'Test', direction: 'North',
    trips: [{ terminalDepartureTime: '08:00' }, { terminalDepartureTime: '25:10' }],
    stops: [
        { stopId: '100', stopName: 'Terminal', routeStopIndex: 0, isTimepoint: true },
        { stopId: '101', stopName: 'Empty', routeStopIndex: 1, isTimepoint: false },
        { stopId: '102', stopName: 'Mall', routeStopIndex: 2, isTimepoint: false },
    ],
    cells: [[[16, 0], [7.5, 2]], [[0, 0], [0, 0]], [null, [4, 8]]],
} as unknown as RouteRidershipHeatmap;

describe('ridership heatmap Excel export', () => {
    it('keeps on-screen colours, hidden stops, not-served cells and totals in the saved file', async () => {
        const built = buildRidershipHeatmapWorkbook({
            heatmap, stopIndices: [0, 2], maxBoard: 16, maxAlight: 8,
            dates: ['2026-09-21', '2026-09-01'], valuesLabel: 'Totals for the period',
        });
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await built.xlsx.writeBuffer());
        const sheet = workbook.getWorksheet('Route 10 North')!;

        expect(sheet.getCell('A2').value).toContain('2026-09-01 to 2026-09-21 · 2 days');
        expect(sheet.getCell('D4').value).toBe('25:10');
        expect(sheet.getCell('B6').value).toBe(16);
        expect(sheet.getCell('B6').fill).toMatchObject({ pattern: 'solid', fgColor: { argb: 'FF22C55E' } });
        expect(sheet.getCell('B6').font.name).toBe('Calibri');
        expect(sheet.getCell('B6').font.color).toEqual({ argb: 'FFFFFFFF' });
        expect(sheet.getCell('C6').value).toBe(0);
        expect(sheet.getCell('C6').numFmt).toContain('—');
        expect(sheet.getCell('D6').numFmt).toBe('0.0');
        expect(sheet.getCell('E7').fill).toMatchObject({ fgColor: { argb: 'FFA78BFA' } });

        expect(sheet.getCell('A7').value).toBe('Mall (102)');
        expect(sheet.getCell('B7').value).toBeNull();
        expect(sheet.getCell('B7').fill).toMatchObject({ pattern: 'lightUp' });

        expect(sheet.getCell('F6').value).toMatchObject({ formula: 'SUMIF($B$5:$E$5,"B",$B6:$E6)', result: 23.5 });
        expect(sheet.getCell('D8').value).toMatchObject({ formula: 'SUM(D6:D7)', result: 11.5 });
        expect(sheet.getCell('F8').value).toMatchObject({ result: 27.5 });
        expect(sheet.getCell('G8').value).toMatchObject({ result: 10 });
    });
});
