// Trips use the school's calendar day, including when staff sign in from another time zone.
const schoolDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function schoolToday(now = new Date()): string {
  return schoolDate.format(now);
}
