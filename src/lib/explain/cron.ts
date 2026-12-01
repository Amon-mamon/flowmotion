/**
 * `describeCron` (docs/node-catalog.md "Plain-language explanations"): a
 * five-field cron in plain words, first match wins. Pure and runtime-neutral:
 * no Date, no locale APIs.
 */

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const NUMBER = /^[0-9]+$/;

function single(field: string, min: number, max: number): number | null {
  if (!NUMBER.test(field)) return null;
  const value = Number(field);
  return value >= min && value <= max ? value : null;
}

function clock(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function describeCron(cron: string): string {
  const fallback = `on the schedule ${cron}`;
  const fields = cron.split(" ");
  if (fields.length !== 5) return fallback;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [string, string, string, string, string];

  if (minute === "*" && hour === "*" && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    return "every minute";
  }
  const everyMinutes = /^\*\/([0-9]+)$/.exec(minute);
  if (everyMinutes?.[1] !== undefined && hour === "*" && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    const n = Number(everyMinutes[1]);
    if (n >= 1) return n === 1 ? "every minute" : `every ${n} minutes`;
  }
  const everyHours = /^\*\/([0-9]+)$/.exec(hour);
  if (minute === "0" && everyHours?.[1] !== undefined && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    const n = Number(everyHours[1]);
    if (n >= 1) return n === 1 ? "every hour" : `every ${n} hours`;
  }
  if (minute === "0" && hour === "*" && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    return "every hour";
  }

  const m = single(minute, 0, 59);
  const h = single(hour, 0, 23);
  if (m === null || h === null || month !== "*") return fallback;
  const at = clock(h, m);
  if (dayOfMonth === "*" && dayOfWeek === "*") return `every day at ${at}`;
  if (dayOfMonth === "*") {
    const day = single(dayOfWeek, 0, 6);
    if (day !== null) return `every ${DAYS[day] ?? ""} at ${at}`;
    if (dayOfWeek === "1-5") return `every weekday at ${at}`;
    return fallback;
  }
  if (dayOfWeek === "*") {
    const day = single(dayOfMonth, 1, 31);
    if (day !== null) return `on day ${day} of every month at ${at}`;
  }
  return fallback;
}
