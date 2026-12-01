import type { SpecializedMonthlyRidership } from './monthlyReport';

/**
 * Figures from the 2025 Monthly Ridership Report PDFs. No December 2025 report exists.
 * `weekdayAverage` is printed under Conventional but includes Transit ON Demand, as those reports state.
 */
const MONTHLY_REPORT_PDF_HISTORY: Readonly<Record<string, {
    weekdayAverage: number;
    specializedTrips: number;
    specializedPriorYearPercent: number;
}>> = {
    '2025-01': { weekdayAverage: 11_866, specializedTrips: 3_000, specializedPriorYearPercent: 94.8 },
    '2025-02': { weekdayAverage: 11_746, specializedTrips: 2_444, specializedPriorYearPercent: 79.1 },
    '2025-03': { weekdayAverage: 12_254, specializedTrips: 3_026, specializedPriorYearPercent: 91.9 },
    '2025-04': { weekdayAverage: 11_169, specializedTrips: 2_899, specializedPriorYearPercent: 88.3 },
    '2025-05': { weekdayAverage: 10_781, specializedTrips: 3_175, specializedPriorYearPercent: 101 },
    '2025-06': { weekdayAverage: 10_500, specializedTrips: 3_098, specializedPriorYearPercent: 104 },
    '2025-07': { weekdayAverage: 10_520, specializedTrips: 3_192, specializedPriorYearPercent: 104 },
    '2025-08': { weekdayAverage: 9_798, specializedTrips: 2_956, specializedPriorYearPercent: 101 },
    '2025-09': { weekdayAverage: 10_273, specializedTrips: 3_278, specializedPriorYearPercent: 107 },
    '2025-10': { weekdayAverage: 9_481, specializedTrips: 3_418, specializedPriorYearPercent: 101 },
    '2025-11': { weekdayAverage: 10_495, specializedTrips: 3_237, specializedPriorYearPercent: 102 },
};

export const COMBINED_WEEKDAY_AVERAGE_HISTORY: Readonly<Record<string, number>> = Object.fromEntries(
    Object.entries(MONTHLY_REPORT_PDF_HISTORY).map(([month, entry]) => [month, entry.weekdayAverage]),
);

/** Adds the PDF Specialized months. An uploaded month always takes priority. */
export function withSpecializedPdfHistory(
    stored: Readonly<Record<string, SpecializedMonthlyRidership>> | null | undefined,
): Record<string, SpecializedMonthlyRidership> {
    const history = Object.fromEntries(Object.entries(MONTHLY_REPORT_PDF_HISTORY).map(([month, entry]) => [month, {
        reportedTrips: entry.specializedTrips,
        priorYearPercent: entry.specializedPriorYearPercent,
    }]));
    return { ...history, ...stored };
}
