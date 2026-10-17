type DateInput = Date | string;

function toDate(value: DateInput, label: string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`ageAt: ${label} is not a valid date: ${String(value)}`);
  }
  return date;
}

/**
 * Age in whole years at the date `at`. The function compares UTC calendar dates.
 * A person born on 29 February completes a year on 1 March in a common year.
 * The result is never negative.
 */
export function ageAt(birthDate: DateInput, at: DateInput): number {
  const birth = toDate(birthDate, 'birthDate');
  const now = toDate(at, 'at');
  let years = now.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - birth.getUTCMonth();
  const dayDiff = now.getUTCDate() - birth.getUTCDate();
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    years -= 1;
  }
  return Math.max(0, years);
}
