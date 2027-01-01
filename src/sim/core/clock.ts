/** Calendar arithmetic. Every year has 365 days. Day 0 is a Monday, March 1. */

export const HOURS_PER_DAY = 24;
export const DAYS_PER_YEAR = 365;
export const RUN_YEARS = 5;
export const RUN_HOURS = RUN_YEARS * DAYS_PER_YEAR * HOURS_PER_DAY;

const MONTHS: readonly (readonly [string, number])[] = [
  ['March', 31],
  ['April', 30],
  ['May', 31],
  ['June', 30],
  ['July', 31],
  ['August', 31],
  ['September', 30],
  ['October', 31],
  ['November', 30],
  ['December', 31],
  ['January', 31],
  ['February', 28],
];
const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const MONTH_OF_DAY: number[] = [];
const DATE_OF_DAY: number[] = [];
MONTHS.forEach(([, length], month) => {
  for (let date = 1; date <= length; date++) {
    MONTH_OF_DAY.push(month);
    DATE_OF_DAY.push(date);
  }
});

export const dayOf = (hour: number): number => Math.floor(hour / HOURS_PER_DAY);
export const hourOfDay = (hour: number): number => hour % HOURS_PER_DAY;
/** 0 is Monday, 6 is Sunday. */
export const weekdayOf = (hour: number): number => dayOf(hour) % 7;
export const isWeekend = (hour: number): boolean => weekdayOf(hour) >= 5;
/** Months since the run began. */
export const monthIndex = (hour: number): number => {
  const day = dayOf(hour);
  return Math.floor(day / DAYS_PER_YEAR) * 12 + MONTH_OF_DAY[day % DAYS_PER_YEAR]!;
};
export const isFirstOfMonth = (hour: number): boolean =>
  DATE_OF_DAY[dayOf(hour) % DAYS_PER_YEAR] === 1;
export const monthName = (hour: number): string =>
  MONTHS[MONTH_OF_DAY[dayOf(hour) % DAYS_PER_YEAR]!]![0];
export const weekdayName = (hour: number): string => WEEKDAYS[weekdayOf(hour)]!;
export const dateLabel = (hour: number): string =>
  `${weekdayName(hour).slice(0, 3)}, ${monthName(hour).slice(0, 3)} ${DATE_OF_DAY[dayOf(hour) % DAYS_PER_YEAR]}`;
export const timeLabel = (hour: number): string => {
  const h = hourOfDay(hour);
  return `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'am' : 'pm'}`;
};
export const yearOf = (hour: number): number => Math.floor(dayOf(hour) / DAYS_PER_YEAR) + 1;
/** 1 in mid-July, 0 in mid-January. */
export const summerness = (hour: number): number =>
  0.5 + 0.5 * Math.cos(((dayOf(hour) - 136) / DAYS_PER_YEAR) * 2 * Math.PI);
/** Hours from now until the clock next reads `target`. Never zero. */
export const hoursUntil = (hour: number, target: number): number =>
  ((target - hourOfDay(hour) + 23) % HOURS_PER_DAY) + 1;
