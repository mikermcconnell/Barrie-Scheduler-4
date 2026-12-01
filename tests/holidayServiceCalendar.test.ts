import { describe, expect, it } from 'vitest';
import { getDefaultHolidayCalendar } from '../utils/holidayServiceCalendar';

describe('default holiday service calendar', () => {
  it('keeps the 2026 dates and service levels used by the Master Schedule workspace', () => {
    expect(getDefaultHolidayCalendar(2026).map(holiday => [holiday.name, holiday.date, holiday.serviceLevel])).toEqual([
      ["New Year's Day", '2026-01-01', 'No Service'],
      ['Family Day', '2026-02-16', 'Sunday'],
      ['Good Friday', '2026-04-03', 'No Service'],
      ['Easter Sunday', '2026-04-05', 'No Service'],
      ['Victoria Day', '2026-05-18', 'No Service'],
      ['Canada Day', '2026-07-01', 'Sunday'],
      ['Civic Holiday', '2026-08-03', 'Sunday'],
      ['Labour Day', '2026-09-07', 'Sunday'],
      ['Thanksgiving', '2026-10-12', 'No Service'],
      ['Christmas Day', '2026-12-25', 'No Service'],
      ['Boxing Day', '2026-12-26', 'Sunday'],
    ]);
  });

  it('handles an early Good Friday that crosses into March, and a May 24 Victoria Day', () => {
    const calendar = getDefaultHolidayCalendar(2027);
    expect(calendar.find(holiday => holiday.name === 'Good Friday')?.date).toBe('2027-03-26');
    expect(calendar.find(holiday => holiday.name === 'Victoria Day')?.date).toBe('2027-05-24');
  });
});
