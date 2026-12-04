/**
 * Birthday helpers: ages, and a calendar file (.ics) so your phone's calendar reminds you.
 * A website can't send notifications by itself, but your calendar can.
 */
import { daysUntilBirthday, isValidBirthday } from './dates';

const md = (b: string) => (b.length === 10 ? b.slice(5) : b);

/** Age they turn on their next birthday, if you know the year. */
export function turningAge(birthday: string | null, today = new Date()): number | null {
  if (!birthday || birthday.length !== 10 || !isValidBirthday(birthday)) return null;
  const year = Number(birthday.slice(0, 4));
  const days = daysUntilBirthday(birthday, today);
  if (days === null) return null;
  const next = new Date(today);
  next.setDate(next.getDate() + days);
  return next.getFullYear() - year;
}

/** 1–12, or null. */
export const birthMonth = (b: string | null) => (b && isValidBirthday(b) ? Number(md(b).slice(0, 2)) : null);
export const birthDay = (b: string | null) => (b && isValidBirthday(b) ? Number(md(b).slice(3, 5)) : null);

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
/** Lines longer than 75 bytes must be folded in .ics files. */
const fold = (line: string) => {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    out.push(rest.slice(0, 73));
    rest = ' ' + rest.slice(73);
  }
  out.push(rest);
  return out.join('\r\n');
};

/**
 * One yearly, all-day event per birthday with a reminder at 9am that morning (and the day before).
 * Open the file on your iPhone or computer and "Add all" to your calendar.
 */
export function birthdaysIcs(people: { id: number; name: string; birthday: string | null }[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Personal CRM//Birthdays//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Birthdays (Personal CRM)'];
  for (const p of people) {
    if (!p.birthday || !isValidBirthday(p.birthday)) continue;
    const [m, d] = md(p.birthday).split('-');
    // Start in the birth year when known (calendars then show "turning N"), else a leap year so Feb 29 works.
    const year = p.birthday.length === 10 ? p.birthday.slice(0, 4) : '2000';
    const start = `${year}${m}${d}`;
    const endDate = new Date(Number(year), Number(m) - 1, Number(d) + 1);
    const end = `${endDate.getFullYear()}${String(endDate.getMonth() + 1).padStart(2, '0')}${String(endDate.getDate()).padStart(2, '0')}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:birthday-${p.id}@personal-crm`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      m === '02' && d === '29' ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY',
      fold(`SUMMARY:${icsText(`🎂 ${p.name}'s birthday`)}`),
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', fold(`DESCRIPTION:${icsText(`${p.name}'s birthday today`)}`), 'TRIGGER:PT9H', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', fold(`DESCRIPTION:${icsText(`${p.name}'s birthday is tomorrow`)}`), 'TRIGGER:-PT15H', 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/**
 * Whose birthday falls on each day of a month (1-based `month`), for the calendar. Feb 29
 * birthdays show on Feb 28 in years without a Feb 29.
 */
export function birthdaysInMonth<T extends { birthday: string | null }>(people: T[], year: number, month: number): Map<number, T[]> {
  const out = new Map<number, T[]>();
  const leap = new Date(year, 1, 29).getMonth() === 1;
  for (const p of people) {
    if (birthMonth(p.birthday) !== month) continue;
    let day = birthDay(p.birthday)!;
    if (month === 2 && day === 29 && !leap) day = 28;
    out.set(day, [...(out.get(day) ?? []), p]);
  }
  return out;
}

/** The age they turn in `year`, if you know their birth year. */
export function ageInYear(birthday: string | null, year: number): number | null {
  if (!birthday || birthday.length !== 10 || !isValidBirthday(birthday)) return null;
  const age = year - Number(birthday.slice(0, 4));
  return age > 0 ? age : null;
}

/** The nth (1-based) weekday (0 = Sunday) of a month, or the last one when n is -1. */
function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  if (n === -1) {
    const last = new Date(year, month, 0);
    return last.getDate() - ((last.getDay() - weekday + 7) % 7);
  }
  const first = new Date(year, month - 1, 1).getDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

/** Easter Sunday (Gregorian), as [month, day]. */
function easter(year: number): [number, number] {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return [Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1];
}


/**
 * Lunar-calendar holidays can't be worked out with a simple formula, so these are looked up
 * (month, day) by year. Extend the tables when they run out.
 */
const LUNAR_NEW_YEAR: Record<number, [number, number]> = {
  2020: [1, 25], 2021: [2, 12], 2022: [2, 1], 2023: [1, 22], 2024: [2, 10], 2025: [1, 29], 2026: [2, 17], 2027: [2, 6],
  2028: [1, 26], 2029: [2, 13], 2030: [2, 3], 2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8],
};
const DIWALI: Record<number, [number, number]> = {
  2020: [11, 14], 2021: [11, 4], 2022: [10, 24], 2023: [11, 12], 2024: [10, 31], 2025: [10, 20], 2026: [11, 8], 2027: [10, 29],
  2028: [10, 17], 2029: [11, 5], 2030: [10, 26], 2031: [11, 14], 2032: [11, 2], 2033: [10, 22], 2034: [11, 10], 2035: [10, 30],
};

/** Major holidays (US, plus Lunar New Year and Diwali) in a month (1-based), by day, like a regular calendar shows. */
export function holidaysInMonth(year: number, month: number): Map<number, string> {
  const list: [number, number, string][] = [
    [1, 1, "New Year's Day"],
    [1, nthWeekday(year, 1, 1, 3), 'Martin Luther King Jr. Day'],
    [2, 14, "Valentine's Day"],
    [2, nthWeekday(year, 2, 1, 3), "Presidents' Day"],
    [3, 17, "St. Patrick's Day"],
    [...easter(year), 'Easter'],
    [5, nthWeekday(year, 5, 0, 2), "Mother's Day"],
    [5, nthWeekday(year, 5, 1, -1), 'Memorial Day'],
    [6, nthWeekday(year, 6, 0, 3), "Father's Day"],
    [6, 19, 'Juneteenth'],
    [7, 4, 'Independence Day'],
    [9, nthWeekday(year, 9, 1, 1), 'Labor Day'],
    [10, nthWeekday(year, 10, 1, 2), 'Columbus Day'],
    [10, 31, 'Halloween'],
    [11, 11, 'Veterans Day'],
    [11, nthWeekday(year, 11, 4, 4), 'Thanksgiving'],
    [12, 24, 'Christmas Eve'],
    [12, 25, 'Christmas'],
    [12, 31, "New Year's Eve"],
  ];
  if (LUNAR_NEW_YEAR[year]) list.push([...LUNAR_NEW_YEAR[year], 'Lunar New Year']);
  if (DIWALI[year]) list.push([...DIWALI[year], 'Diwali']);
  const out = new Map<number, string>();
  for (const [m, d, name] of list) if (m === month) out.set(d, out.has(d) ? `${out.get(d)} · ${name}` : name);
  return out;
}
