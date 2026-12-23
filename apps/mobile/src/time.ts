// When messages were sent, in the phone's own time zone and clock. No UI and no state.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_MS = 86_400_000;

const two = (n: number) => String(n).padStart(2, "0");

/** The local day of a moment, "2026-12-19": the same for every message sent that day here. */
export function dayKey(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** "Today", "Yesterday", "Tuesday" within the week, "Dec 14" this year, else "Dec 14, 2025". */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const that = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.round((today - that) / DAY_MS);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo > 1 && daysAgo < 7) return WEEKDAYS[date.getDay()]!;
  const short = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return date.getFullYear() === now.getFullYear() ? short : `${short}, ${date.getFullYear()}`;
}

/** "2:05 PM" on a 12-hour clock, "14:05" on a 24-hour one. */
export function timeOf(iso: string, hourCycle: "h11" | "h12" | "h23" | "h24" = "h12"): string {
  const date = new Date(iso);
  const hours = date.getHours();
  const minutes = two(date.getMinutes());
  if (hourCycle === "h23" || hourCycle === "h24") return `${two(hours)}:${minutes}`;
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}
