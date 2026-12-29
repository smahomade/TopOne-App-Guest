import type { OpeningTime } from '@/lib/adminContent';
import { describeDay, formatTime, getMinutes, groupHolidays, type Holiday, type HolidayGroup } from '@/lib/holidayHours';

export { formatTime };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// The salon's days count from Monday as 0
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Days the salon is likely to be shut, whatever its usual hours say. Only for
// when staff haven't given that day's hours.
const HOLIDAYS = ['12-25', '12-26', '1-1'];

// How far ahead customers hear about holiday hours, and the next opening
const DAYS_AHEAD = 31;

type Hours = { close: number; open: number };

const BOOKING_STEP = 15;
// The last booking is this long before closing
const SHORTEST_BOOKING = 30;

// For a day the salon hasn't filled in
const USUAL_HOURS: Hours = { close: 18 * 60, open: 9 * 60 };

/** `month` counts from January as 1. */
export function isHoliday(month: number, day: number): boolean {
  return HOLIDAYS.includes(`${month}-${day}`);
}

/**
 * What the salon's clock shows, as the UTC parts of a Date. A customer's own
 * clock can be hours away from it when they're abroad.
 */
function getSalonTime(now: Date): Date {
  // UK clocks go forward on the last Sunday of March and back on the last
  // Sunday of October, both at 1am UTC.
  const getClockChange = (month: number) => {
    const lastDay = new Date(Date.UTC(now.getUTCFullYear(), month + 1, 0, 1));

    return lastDay.getTime() - lastDay.getUTCDay() * DAY_MS;
  };
  const isSummerTime = now.getTime() >= getClockChange(2) && now.getTime() < getClockChange(9);

  return new Date(now.getTime() + (isSummerTime ? HOUR_MS : 0));
}

/** A Date's UTC day as "2026-12-29". */
function getDateValue(day: Date): string {
  return day.toISOString().slice(0, 10);
}

/** Null when that day hasn't been filled in properly. */
function getHours(openingTimes: OpeningTime[], holidays: Holiday[], day: Date): Hours | 'closed' | null {
  const times =
    holidays.find((holiday) => holiday.day === getDateValue(day)) ??
    openingTimes.find(({ dayOfWeek }) => dayOfWeek === (day.getUTCDay() + 6) % 7);

  if (times?.isClosed) {
    return 'closed';
  }

  const open = getMinutes(times?.openTime);
  const close = getMinutes(times?.closeTime);

  return open !== null && close !== null && open < close ? { close, open } : null;
}

/** Today where the salon is, as "2026-12-29". */
export function getSalonDate(now: Date): string {
  return getDateValue(getSalonTime(now));
}

/**
 * The times a customer can ask for on a day such as "2026-12-29", as minutes
 * since midnight: every quarter of an hour while the salon is open. Today only
 * has the ones still to come.
 */
export function getBookingTimes(openingTimes: OpeningTime[], holidays: Holiday[], date: string, now: Date): number[] {
  const hours = getHours(openingTimes, holidays, new Date(`${date}T00:00:00Z`)) ?? USUAL_HOURS;
  const today = getSalonDate(now);

  if (hours === 'closed' || date < today) {
    return [];
  }

  const salonTime = getSalonTime(now);
  const minutesNow = date === today ? salonTime.getUTCHours() * 60 + salonTime.getUTCMinutes() : -1;
  const times: number[] = [];
  const first = Math.ceil(hours.open / BOOKING_STEP) * BOOKING_STEP;

  for (let minutes = first; minutes + SHORTEST_BOOKING <= hours.close; minutes += BOOKING_STEP) {
    if (minutes > minutesNow) {
      times.push(minutes);
    }
  }

  return times;
}

/**
 * One line such as "Open today until 7pm" or "Closed now, opens tomorrow at
 * 10am". Null when the salon hasn't given today's hours.
 */
export function getOpeningStatus(openingTimes: OpeningTime[], holidays: Holiday[], now: Date): string | null {
  const today = getSalonTime(now);
  const minutesNow = today.getUTCHours() * 60 + today.getUTCMinutes();
  // A likely holiday that staff haven't given any hours for
  const isUncertain = (day: Date) =>
    isHoliday(day.getUTCMonth() + 1, day.getUTCDate()) && !holidays.some((holiday) => holiday.day === getDateValue(day));
  const hoursToday = getHours(openingTimes, holidays, today);

  if (!hoursToday) {
    return null;
  }

  if (hoursToday !== 'closed') {
    if (isUncertain(today)) {
      return "It's a holiday today, so our hours may differ";
    }

    if (minutesNow < hoursToday.open) {
      return `Opens today at ${formatTime(hoursToday.open)}`;
    }

    if (minutesNow < hoursToday.close) {
      return `Open today until ${formatTime(hoursToday.close)}`;
    }
  }

  const closed = hoursToday === 'closed' ? 'Closed today' : 'Closed now';

  for (let daysAhead = 1; daysAhead <= DAYS_AHEAD; daysAhead += 1) {
    const day = new Date(today.getTime() + daysAhead * DAY_MS);
    const hours = getHours(openingTimes, holidays, day);

    // No promise about a holiday, or a day that hasn't been filled in
    if (!hours || (hours !== 'closed' && isUncertain(day))) {
      break;
    }

    if (hours !== 'closed') {
      const weekday = daysAhead < 7 ? WEEKDAYS[(day.getUTCDay() + 6) % 7] : describeDay(getDateValue(day));

      return `${closed}, opens ${daysAhead === 1 ? 'tomorrow' : weekday} at ${formatTime(hours.open)}`;
    }
  }

  return closed;
}

/** The holiday hours to tell customers about now: from today to a month ahead. */
export function getComingHolidays(holidays: Holiday[], now: Date): HolidayGroup[] {
  const today = getSalonDate(now);
  const lastDay = getSalonDate(new Date(now.getTime() + DAYS_AHEAD * DAY_MS));

  // By their first day, so a long closure never looks like it ends sooner
  return groupHolidays(holidays.filter(({ day }) => day >= today)).filter((group) => group.holidays[0].day <= lastDay);
}
