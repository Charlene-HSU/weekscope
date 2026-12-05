export type Provider = "google" | "github";
export interface Session {
  user_id: string;
  csrf_token: string;
  providers: Provider[];
  current_provider: Provider;
}
export interface WorkingHour {
  weekday: number;
  start: string;
  end: string;
}
export interface Settings {
  timezone: string;
  working_hours: WorkingHour[];
}
export interface Task {
  id: string;
  title: string;
  deadline: string | null;
  scheduled_date: string | null;
  remaining_minutes: number | null;
}
export interface Connection {
  connected: boolean;
  status: "disconnected" | "pending" | "ready" | "incomplete" | "reauthorize";
  last_successful_sync: string | null;
  calendars: { id: string; name: string }[];
  selected_calendar_ids: string[];
}
export interface Slot {
  start: string;
  end: string;
}
export interface PlanTask extends Omit<Task, "remaining_minutes"> {
  estimate_minutes: number | null;
  slots: Slot[];
  remaining_minutes: number | null;
  shortfall_minutes: number | null;
}
export interface Schedule {
  snapshot_id: string;
  week_start: string;
  timezone: string;
  calculated_at: string;
  working: Slot[];
  busy: Slot[];
  unknown: Slot[];
  tasks: PlanTask[];
}
export interface Change {
  id: string;
  title: string;
  original_slots: Slot[];
  new_slots: Slot[];
  original_shortfall_minutes: number | null;
  new_shortfall_minutes: number | null;
  shortfall_delta_minutes: number | null;
}
export interface Simulation {
  schedule: Schedule;
  changes: Change[];
}
