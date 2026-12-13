// Today as YYYY-MM-DD in the device's own timezone (the school's, for an office PC or a crew phone).
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// Calls back with the new date when the day changes while the page stays open (a phone left on
// overnight). Checked when the page comes back into view and once a minute. Returns a cleanup.
export function watchNewDay(onNewDay: (previous: string, today: string) => void, today = localToday): () => void {
  let last = today();
  const check = () => {
    const now = today();
    if (now !== last) { const previous = last; last = now; onNewDay(previous, now); }
  };
  const timer = setInterval(check, 60_000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
  };
}
