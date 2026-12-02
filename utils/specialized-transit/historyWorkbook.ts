import * as XLSX from 'xlsx';
import { parseSpecializedTransitHistoryRows, type SpecializedTransitHistoryParseResult } from './history';

const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;

export function parseSpecializedTransitHistoryWorkbook(bytes: ArrayBuffer): SpecializedTransitHistoryParseResult {
  if (bytes.byteLength > MAX_WORKBOOK_BYTES) throw new Error('The workbook is larger than the 5 MB limit.');
  const workbook = XLSX.read(bytes, { type: 'array' });
  return parseSpecializedTransitHistoryRows(workbook.SheetNames.map(name => (
    XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true })
  )));
}
