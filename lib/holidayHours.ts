// Days when a salon is closed or has different hours, such as Christmas. Staff
// add them from their Home page, and they replace that weekday's usual hours.
// The customer and staff apps have the same copy of this file, so staff see
// them written exactly as customers will.

export type Holiday = {
  closeTime: string | null;
  // Such as "2026-12-25"
  day: string;
  isClosed: boolean;
  openTime: string | null;
};

export type HolidayRow = {
  close_time: string | null;
  day: string;
  is_closed: boolean;
  open_time: string | null;
};

// Days next to each other with the same hours
export type HolidayGroup = {
  // "Fri 25 – Sat 26 Dec"
  days: string;
  holidays: Holiday[];
  // "Closed" or "10am – 4pm"
  hours: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const getDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** "10:30:00" as minutes since midnight. */
export function getMinutes(time: string | null | undefined): number | null {
  const match = time?.match(/^(\d{1,2}):(\d{2})/);

  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Minutes since midnight as "7pm" or "9:30am". */
export function formatTime(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;

  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}${hour % 24 < 12 ? 'am' : 'pm'}`;
}

/** "2026-12-31" as "Thu 31 Dec". */
export function describeDay(day: string): string {
  const date = getDate(day);

  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/** "Fri 25 – Sat 26 Dec", or "Thu 31 Dec – Fri 1 Jan" when the month changes. */
function describeDays(firstDay: string, lastDay: string): string {
  if (firstDay === lastDay) {
    return describeDay(firstDay);
  }

  const isSameMonth = firstDay.slice(0, 7) === lastDay.slice(0, 7);
  const first = describeDay(firstDay);

  return `${isSameMonth ? first.slice(0, first.lastIndexOf(' ')) : first} – ${describeDay(lastDay)}`;
}

function describeHours({ closeTime, isClosed, openTime }: Holiday): string {
  const open = getMinutes(openTime);
  const close = getMinutes(closeTime);

  return isClosed || open === null || close === null ? 'Closed' : `${formatTime(open)} – ${formatTime(close)}`;
}

export function readHolidays(rows: HolidayRow[]): Holiday[] {
  return rows
    .map((row) => ({ closeTime: row.close_time, day: row.day, isClosed: row.is_closed, openTime: row.open_time }))
    .sort((left, right) => left.day.localeCompare(right.day));
}

/** Holidays in date order, with days that belong together as one. */
export function groupHolidays(holidays: Holiday[]): HolidayGroup[] {
  const groups: Holiday[][] = [];

  for (const holiday of holidays) {
    const group = groups.at(-1);
    const dayBefore = group?.at(-1);
    const isNextDay = dayBefore && getDate(holiday.day).getTime() - getDate(dayBefore.day).getTime() === DAY_MS;

    if (group && isNextDay && describeHours(dayBefore) === describeHours(holiday)) {
      group.push(holiday);
    } else {
      groups.push([holiday]);
    }
  }

  return groups.map((group) => ({
    days: describeDays(group[0].day, group[group.length - 1].day),
    holidays: group,
    hours: describeHours(group[0]),
  }));
}
