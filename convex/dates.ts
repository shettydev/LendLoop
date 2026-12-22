// Loan dates are calendar days, stored as "YYYY-MM-DD" so they compare as strings.
// shortcut: "today" is UTC, so days roll over at UTC midnight; use the neighborhood's
// time zone here once LendLoop serves a specific place.
export const today = () => new Date().toISOString().slice(0, 10);

export function isDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
