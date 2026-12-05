import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { dayAfter, instant, localInput, scenarioRequest, slotLabel, weekStart } from "./time";
import type { Schedule } from "./models";
import { languages, message } from "@/content";
const { duration } = languages["en-US"];
const schedule: Schedule = {
  snapshot_id: "fictional-week",
  week_start: "2026-03-02",
  calculated_at: "2026-03-02T00:00:00Z",
  timezone: "America/New_York",
  working: [],
  busy: [],
  unknown: [],
  tasks: [],
};
describe("local time in a workspace", () => {
  it("uses the workspace calendar date at a week boundary", () => {
    const now = DateTime.fromISO("2026-02-01T18:30:00Z");
    expect(weekStart("Asia/Taipei", now)).toBe("2026-02-02");
    expect(weekStart("America/New_York", now)).toBe("2026-01-26");
    expect(dayAfter("2026-12-28", 7)).toBe("2027-01-04");
  });
  it("round-trips an entered local minute independently of the browser zone", () => {
    expect(localInput("2026-01-04T17:15:00Z", "Asia/Taipei")).toBe("2026-01-05T01:15");
    expect(instant("2026-01-05T01:15", "Asia/Taipei")).toBe("2026-01-04T17:15:00Z");
  });
  it("rejects skipped or ambiguous clock hours in manually typed inputs", () => {
    expect(instant("2026-03-08T02:30", "America/New_York")).toBeNull();
    expect(instant("2026-11-01T01:30", "America/New_York")).toBeNull();
    expect(instant("", "UTC")).toBeNull();
  });
  it("supports either occurrence of a repeated local time entered by keyboard", () => {
    expect(instant("2026-11-01T01:30", "America/New_York", -240)).toBe("2026-11-01T05:30:00Z");
    expect(instant("2026-11-01T01:30", "America/New_York", -300)).toBe("2026-11-01T06:30:00Z");
  });
  it("represents cross-midnight events and repeated hours in text", () => {
    expect(
      slotLabel({ start: "2026-07-04T23:30:00Z", end: "2026-07-05T00:30:00Z" }, "UTC"),
    ).toMatch(/Jul 4.*Jul 5/);
    expect(
      slotLabel({ start: "2026-11-01T05:30:00Z", end: "2026-11-01T06:30:00Z" }, "America/New_York"),
    ).toMatch(/EDT.*EST/);
  });
});
describe("scenario inputs", () => {
  it("allows an exclusive end at the next Monday after DST changes", () => {
    const slot = { start: "2026-03-08T23:00:00-04:00", end: "2026-03-09T00:00:00-04:00" };
    expect(scenarioRequest(schedule, slot)).toEqual({
      snapshot_id: "fictional-week",
      change: { kind: "unavailable", ...slot },
    });
  });
  it.each([
    { start: "2026-03-02T04:59:00Z", end: "2026-03-03T18:00:00Z" },
    { start: "2026-03-08T15:00:00Z", end: "2026-03-09T04:01:00Z" },
    { start: "2026-03-04T10:00:00Z", end: "2026-03-04T10:00:00Z" },
  ])("rejects empty or out-of-week removals", (slot) => {
    expect(scenarioRequest(schedule, slot)).toBeNull();
  });
});
it("inserts durations into complete named-placeholder messages", () => {
  expect(message("{duration} short before the deadline", { duration: duration(125) })).toBe(
    "2 hr 5 min short before the deadline",
  );
  expect(duration(0)).toBe("0 min");
});

it("keeps named placeholders in the Traditional Chinese translation", () => {
  const english = languages["en-US"].copy;
  const chinese = languages["zh-TW"].copy;
  const placeholders = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();
  for (const key of Object.keys(english) as (keyof typeof english)[]) {
    expect(placeholders(chinese[key]), key).toEqual(placeholders(english[key]));
  }
  const slot = { start: "2026-06-01T16:00:00Z", end: "2026-06-01T18:05:00Z" };
  expect(languages["zh-TW"].slotLabel(slot, "Asia/Taipei")).toMatch(/週二.*00:00.*02:05/);
  expect(languages["zh-TW"].duration(125)).toBe("2 小時 5 分鐘");
});
