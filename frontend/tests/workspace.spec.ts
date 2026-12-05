import { expect, test, type Page } from "@playwright/test";
import type { Schedule, Slot } from "../src/lib/models";
const slot = (day: number, hours: number): Slot => ({
  start: `2026-06-0${day}T09:00:00Z`,
  end: `2026-06-0${day}T${String(9 + hours).padStart(2, "0")}:00:00Z`,
});
const sessions = [slot(3, 2), slot(4, 2), slot(5, 1)];
const plan: Schedule = {
  snapshot_id: "sample",
  timezone: "UTC",
  week_start: "2026-06-01",
  calculated_at: "2026-06-01T08:00:00Z",
  working: sessions,
  busy: [],
  unknown: [],
  tasks: [
    {
      id: "report",
      title: "Write field notes",
      deadline: "2026-06-05T16:00:00Z",
      scheduled_date: null,
      estimate_minutes: 300,
      remaining_minutes: 0,
      shortfall_minutes: 0,
      slots: sessions,
    },
  ],
};
async function workspace(page: Page) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/session")
      return route.fulfill({
        json: {
          user_id: "demo",
          csrf_token: "sample-token",
          current_provider: "github",
          providers: ["github"],
        },
      });
    if (path === "/api/connections/google")
      return route.fulfill({
        json: {
          connected: false,
          status: "disconnected",
          last_successful_sync: null,
          calendars: [],
          selected_calendar_ids: [],
        },
      });
    if (path === "/api/schedules") return route.fulfill({ json: plan });
    if (path === "/api/simulations") {
      expect(route.request().headers()["x-csrf-token"]).toBe("sample-token");
      const requested = route.request().postDataJSON();
      expect(requested.snapshot_id).toBe(plan.snapshot_id);
      expect(requested.change.kind).toBe("unavailable");
      expect(Date.parse(requested.change.start)).toBe(Date.parse(sessions[1].start));
      expect(Date.parse(requested.change.end)).toBe(Date.parse(sessions[1].end));
      const slots = [sessions[0], sessions[2]];
      return route.fulfill({
        json: {
          schedule: {
            ...plan,
            tasks: [{ ...plan.tasks[0], slots, shortfall_minutes: 120, remaining_minutes: 120 }],
          },
          changes: [
            {
              id: "report",
              title: "Write field notes",
              original_slots: sessions,
              new_slots: slots,
              original_shortfall_minutes: 0,
              new_shortfall_minutes: 120,
              shortfall_delta_minutes: 120,
            },
          ],
        },
      });
    }
    return route.fulfill({ status: 404 });
  });
}
async function tabTo(page: Page, role: "button" | "link", name: string) {
  const control = page.getByRole(role, { name, exact: true });
  for (let i = 0; i < 32; i++) {
    if (await control.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("Keyboard focus did not reach " + name);
}
test("keyboard selects a session, compares before and after, then restores the baseline", async ({
  page,
}) => {
  await workspace(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Weekly calendar" })).toBeVisible();
  await expect(page.locator('header [aria-current="page"]')).toHaveCount(1);
  await tabTo(page, "button", "What if I lose time?");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Start", { exact: true }).fill("2026-06-04T09:00");
  await dialog.getByLabel("End", { exact: true }).fill("2026-06-04T11:00");
  await tabTo(page, "button", "Run a simulation");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "What-if results" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Original schedule" })).toBeVisible();
  await expect(page.getByText("The shortfall grew by 2 hr.")).toBeVisible();
  await page.getByRole("button", { name: "Exit simulation" }).click();
  await expect(page.getByRole("heading", { name: "What-if results" })).toHaveCount(0);
  await page.getByRole("button", { name: "What if I lose time?", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
test("mobile agenda can select a slot and navigate with the menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await workspace(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Thu, Jun 4, 2026" })).toBeVisible();
  await page.getByRole("button", { name: /Test losing Thu, Jun 4/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Start", { exact: true })).toHaveValue("2026-06-04T09:00");
  await dialog.getByRole("button", { name: "Run a simulation" }).click();
  const original = await page
    .getByRole("heading", { name: "Original schedule", exact: true })
    .boundingBox();
  const simulated = await page
    .getByRole("heading", { name: "Simulated schedule", exact: true })
    .first()
    .boundingBox();
  expect(simulated!.y).toBeGreaterThan(original!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
});
test("signed-out visitors see both providers and a distinct unknown-page state", async ({
  page,
}) => {
  await page.route("**/api/session", (route) =>
    route.fulfill({ status: 401, json: { detail: "Sign in" } }),
  );
  await page.goto("/");
  const google = page.getByRole("link", { name: "Continue with Google" }),
    github = page.getByRole("link", { name: "Continue with GitHub" });
  await expect(google).toHaveAttribute("href", "/api/auth/google/start");
  await expect(github).toHaveAttribute("href", "/api/auth/github/start");
  expect((await google.boundingBox())?.height).toEqual((await github.boundingBox())?.height);
  await page.goto("/nonexistent-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("editing effort preserves a previously stored deadline and calendar date", async ({
  page,
}) => {
  await workspace(page);
  const settings = { timezone: "Asia/Taipei", working_hours: [] };
  const task = {
    id: "field-notes",
    title: "Field notes",
    remaining_minutes: 60,
    deadline: "2026-06-05T08:00:30Z",
    scheduled_date: "2026-06-03",
  };
  await page.route("**/api/settings", (route) => route.fulfill({ json: settings }));
  await page.route("**/api/tasks", (route) => route.fulfill({ json: [task] }));
  await page.route("**/api/tasks/field-notes", (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({ remaining_minutes: 90 });
    task.remaining_minutes = 90;
    return route.fulfill({ json: task });
  });
  await page.goto("/tasks");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Deadline", { exact: true })).toHaveValue("2026-06-05T16:00");
  await dialog.getByLabel("Remaining effort (minutes)").fill("90");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("1 hr 30 min estimated")).toBeVisible();
  await expect(page.getByText(/Scheduled date: Wed, Jun 3, 2026/)).toBeVisible();
});

test("can remove a vanished calendar and sync the surviving selection", async ({ page }) => {
  await workspace(page);
  const connection = {
    connected: true,
    status: "ready",
    last_successful_sync: "2026-06-01T03:00:00Z",
    calendars: [
      { id: "work", name: "Work calendar" },
      { id: "lost", name: "Old calendar" },
    ],
    selected_calendar_ids: ["work", "lost"],
  };
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { timezone: "Asia/Taipei", working_hours: [] } }),
  );
  await page.route("**/api/connections/google", (route) => route.fulfill({ json: connection }));
  await page.route("**/api/connections/google/sync", (route) => {
    connection.calendars = connection.calendars.filter((calendar) => calendar.id === "work");
    connection.status = connection.selected_calendar_ids.includes("lost") ? "incomplete" : "ready";
    return route.fulfill({ json: connection });
  });
  await page.route("**/api/connections/google/calendars", (route) => {
    expect(route.request().postDataJSON()).toEqual({ calendar_ids: ["work"] });
    connection.selected_calendar_ids = ["work"];
    connection.status = "pending";
    return route.fulfill({ json: connection });
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sync current week" }).click();
  await expect(page.getByRole("alert")).toContainText("Sync failed");
  await expect(page.getByText("Changes saved.", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/previously selected calendar is no longer available/)).toBeVisible();
  await page.getByRole("button", { name: "Save calendars" }).click();
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sync current week" }).click();
  await expect(page.getByText("Sync complete.", { exact: true })).toBeVisible();
});
test("can refresh a fully covered displayed week and see a lost grant", async ({ page }) => {
  await workspace(page);
  const connection = {
    connected: true,
    status: "ready",
    last_successful_sync: "2026-06-01T03:00:00Z",
    calendars: [],
    selected_calendar_ids: [],
  };
  await page.route("**/api/connections/google", (route) => route.fulfill({ json: connection }));
  await page.route("**/api/connections/google/sync", (route) => {
    expect(route.request().postDataJSON()).toEqual({ week_start: plan.week_start });
    connection.status = "reauthorize";
    return route.fulfill({ json: connection });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sync this week" }).click();
  await expect(page.getByRole("alert")).toContainText("grant needs to be renewed");
  await expect(page.getByRole("link", { name: "Reconnect Google" })).toBeVisible();
});

test("provider callbacks explain conflicting connections and recent sign-in requirements in settings", async ({
  page,
}) => {
  await workspace(page);
  await page.route("**/api/settings", (route) =>
    route.fulfill({ json: { timezone: "UTC", working_hours: [] } }),
  );
  for (const [query, expected] of [
    [
      "connection=in_use",
      "This Google account is already connected to another workspace. Disconnect it there first.",
    ],
    ["auth_error=reauth_required", "Sign in to Google again in this browser, then retry linking."],
    [
      "auth_error=reauth_unavailable",
      "Google could not verify a recent sign-in. Contact the Weekscope operator.",
    ],
  ]) {
    await page.goto("/settings?" + query);
    await expect(page.getByRole("alert")).toHaveText(expected);
  }
  await page.goto("/settings?auth_error=identity_in_use&provider=google");
  const google = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Google" }) });
  await expect(google.getByRole("alert")).toHaveText(
    "This identity is already linked to another account.",
  );
  await expect(google.getByRole("button", { name: "Link Google" })).toBeVisible();
});

test("switching language preserves the simulated week and remembers the choice", async ({
  page,
}) => {
  await workspace(page);
  await page.goto("/");
  await page.getByRole("button", { name: "切換為繁體中文" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
  await expect(page.locator(".fc-col-header-cell").first()).toContainText("週一");
  await page.getByRole("button", { name: "少一段時間會怎樣？", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("開始時間", { exact: true }).fill("2026-06-04T09:00");
  await dialog.getByLabel("結束時間", { exact: true }).fill("2026-06-04T11:00");
  await dialog.getByRole("button", { name: "開始模擬" }).click();
  await expect(page.getByText("截止前所缺的時間增加了 2 小時。")).toBeVisible();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.getByText("The shortfall grew by 2 hr.")).toBeVisible();
  await page.getByRole("button", { name: "切換為繁體中文" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "每週行事曆" })).toBeVisible();
});

test.describe("Traditional Chinese browser", () => {
  test.use({ locale: "zh-TW", viewport: { width: 390, height: 844 } });
  test("the mobile language menu preserves unsaved settings and translates existing errors", async ({
    page,
  }) => {
    await workspace(page);
    await page.route("**/api/settings", (route) =>
      route.fulfill({ json: { timezone: "Asia/Taipei", working_hours: [] } }),
    );
    await page.goto("/settings?auth_error=identity_in_use&provider=google");
    await expect(page.getByRole("alert")).toHaveText("這個身分已連結到另一個帳號。");
    await page.getByRole("button", { name: "新增時段" }).click();
    await page.getByLabel("開始", { exact: true }).fill("10:30");
    await page.getByRole("button", { name: "選單" }).click();
    await page.getByRole("menuitem", { name: "Switch to English" }).click();
    await expect(page.getByLabel("From", { exact: true })).toHaveValue("10:30");
    await expect(page.getByRole("alert")).toHaveText(
      "This identity is already linked to another account.",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
});
