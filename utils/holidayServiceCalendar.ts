export type HolidayServiceLevel = 'No Service' | 'Sunday' | 'Saturday' | 'Weekday';

export interface DefaultHoliday {
    name: string;
    /** Calendar date as YYYY-MM-DD. */
    date: string;
    serviceLevel: HolidayServiceLevel;
}

function isoDate(year: number, month: number, day: number): string {
    return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** Day of the month for the nth Monday (1 = first). */
function nthMonday(year: number, month: number, nth: number): number {
    const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((8 - firstDay) % 7) + ((nth - 1) * 7);
}

// Anonymous Gregorian algorithm. Returns the month (1-based) and day of Easter Sunday.
function easterSunday(year: number): { month: number; day: number } {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = ((19 * a) + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + (2 * e) + (2 * i) - h - k) % 7;
    const m = Math.floor((a + (11 * h) + (22 * l)) / 451);
    return {
        month: Math.floor((h + l - (7 * m) + 114) / 31),
        day: ((h + l - (7 * m) + 114) % 31) + 1,
    };
}

/** Default holiday service levels shared by the Master Schedule workspace and the monthly email. */
export function getDefaultHolidayCalendar(year: number): DefaultHoliday[] {
    const easter = easterSunday(year);
    // Victoria Day is the Monday on or before May 24.
    const may24Day = new Date(Date.UTC(year, 4, 24)).getUTCDay();
    return [
        { name: "New Year's Day", date: isoDate(year, 1, 1), serviceLevel: 'No Service' },
        { name: 'Family Day', date: isoDate(year, 2, nthMonday(year, 2, 3)), serviceLevel: 'Sunday' },
        { name: 'Good Friday', date: isoDate(year, easter.month, easter.day - 2), serviceLevel: 'No Service' },
        { name: 'Easter Sunday', date: isoDate(year, easter.month, easter.day), serviceLevel: 'No Service' },
        { name: 'Victoria Day', date: isoDate(year, 5, 24 - ((may24Day + 6) % 7)), serviceLevel: 'No Service' },
        { name: 'Canada Day', date: isoDate(year, 7, 1), serviceLevel: 'Sunday' },
        { name: 'Civic Holiday', date: isoDate(year, 8, nthMonday(year, 8, 1)), serviceLevel: 'Sunday' },
        { name: 'Labour Day', date: isoDate(year, 9, nthMonday(year, 9, 1)), serviceLevel: 'Sunday' },
        { name: 'Thanksgiving', date: isoDate(year, 10, nthMonday(year, 10, 2)), serviceLevel: 'No Service' },
        { name: 'Christmas Day', date: isoDate(year, 12, 25), serviceLevel: 'No Service' },
        { name: 'Boxing Day', date: isoDate(year, 12, 26), serviceLevel: 'Sunday' },
    ];
}
