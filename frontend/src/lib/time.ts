import { DateTime, IANAZone } from "luxon";
import type { Schedule, Slot } from "./models";

export function inZone(value: string, zone: string) {
  return DateTime.fromISO(value, { zone, locale: "en-US" });
}
export function localInput(value: string, zone: string) {
  return inZone(value, zone).toFormat("yyyy-MM-dd'T'HH:mm");
}
export function possibleTimes(local: string, zone: string) {
  const time = inZone(local, zone);
  if (!time.isValid || time.toFormat("yyyy-MM-dd'T'HH:mm") !== local) return [];
  return time.getPossibleOffsets();
}
export function localTime(value: string | null, zone: string) {
  return {
    local: value ? localInput(value, zone) : "",
    offset: value ? inZone(value, zone).offset : null,
  };
}
export function instant(local: string, zone: string, offset: number | null = null) {
  const times = possibleTimes(local, zone);
  const time =
    times.length === 1 ? times[0] : times.find((candidate) => candidate.offset === offset);
  return time?.toUTC().toISO({ suppressMilliseconds: true }) ?? null;
}
export function dateLabel(
  value: string,
  zone: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  },
  locale = "en-US",
) {
  return inZone(value, zone)
    .setLocale(locale)
    .toLocaleString(locale === "zh-TW" ? { ...options, hour12: false } : options);
}
export function slotLabel(slot: Slot, zone: string, locale = "en-US") {
  const first = inZone(slot.start, zone),
    last = inZone(slot.end, zone);
  const dayOptions: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
  };
  const clock = locale === "zh-TW" ? "HH:mm" : "h:mm a";
  const lastDay = first.hasSame(last, "day")
    ? ""
    : dateLabel(slot.end, zone, dayOptions, locale) + " ";
  const offset =
    first.offset === last.offset &&
    first.getPossibleOffsets().length === 1 &&
    last.getPossibleOffsets().length === 1
      ? ""
      : " ZZZZ";
  return (
    dateLabel(slot.start, zone, dayOptions, locale) +
    " · " +
    first.setLocale(locale).toFormat(clock + offset) +
    " – " +
    lastDay +
    last.setLocale(locale).toFormat(clock + offset)
  );
}
export function weekStart(zone: string, now: DateTime = DateTime.now()) {
  return now.setZone(zone).startOf("week").toISODate()!;
}
export function dayAfter(day: string, days: number) {
  return DateTime.fromISO(day, { zone: "UTC" }).plus({ days }).toISODate()!;
}
export function validZone(zone: string) {
  return zone === "UTC" || IANAZone.isValidZone(zone);
}
export function scenarioRequest(schedule: Schedule, slot: Slot) {
  const a = DateTime.fromISO(slot.start),
    b = DateTime.fromISO(slot.end);
  const monday = inZone(schedule.week_start, schedule.timezone).startOf("day"),
    next = monday.plus({ weeks: 1 });
  if (!a.isValid || !b.isValid || b <= a || a < monday || b > next) return null;
  return {
    snapshot_id: schedule.snapshot_id,
    change: { kind: "unavailable" as const, start: slot.start, end: slot.end },
  };
}
