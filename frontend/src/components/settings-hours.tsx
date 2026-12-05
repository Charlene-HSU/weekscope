import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "./ui/button";
import { Feedback, IconButton, Input } from "./ui/shared";
import { useContent, type MessageKey } from "@/content";
import { api, errorKey } from "@/lib/api";
import type { Settings, WorkingHour } from "@/lib/models";
import { useSession } from "@/lib/session";
import { validZone } from "@/lib/time";

function validHours(rows: WorkingHour[]) {
  return rows.every((row) => row.start !== "" && row.end !== "" && row.start < row.end);
}
export function Hours({ initial, onSaved }: { initial: Settings; onSaved: (s: Settings) => void }) {
  const { copy, weekdays } = useContent();
  const { session } = useSession();
  const [zone, setZone] = useState(initial.timezone);
  const [rows, setRows] = useState(() =>
    initial.working_hours.map((row, i) => ({ ...row, key: i })),
  );
  const [next, setNext] = useState(rows.length),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState<MessageKey>(),
    [error, setError] = useState<MessageKey>();
  const zones =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  function update(key: number, patch: Partial<WorkingHour>) {
    setRows(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setStatus(undefined);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(undefined);
    setStatus(undefined);
    if (!validZone(zone)) {
      setError("invalidZone");
      return;
    }
    if (!validHours(rows)) {
      setError("invalidHours");
      return;
    }
    setBusy(true);
    try {
      const settings = await api<Settings>("/settings", {
        method: "PUT",
        csrf: session.csrf_token,
        body: {
          timezone: zone,
          working_hours: rows.map(({ weekday, start, end }) => ({ weekday, start, end })),
        },
      });
      onSaved(settings);
      setStatus("saved");
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2 className="panel-heading">{copy.working}</h2>
      <p className="mt-2 text-paragraph text-gray">{copy.workingHelp}</p>
      <form className="form" onSubmit={save}>
        <label className="max-w-sm">
          {copy.timeZone}
          <Input
            value={zone}
            required
            list="timezone-options"
            onChange={(e) => {
              setZone(e.target.value);
              setStatus(undefined);
            }}
          />
          <span className="text-body font-normal text-gray">{copy.zoneHelp}</span>
        </label>
        <datalist id="timezone-options">
          {zones.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div className="flex flex-col gap-3">
          {!rows.length && <p className="text-body text-gray">{copy.noHours}</p>}
          {rows.map((row) => (
            <div
              className="grid grid-cols-2 items-end gap-2 border-b border-rule pb-3 sm:flex"
              key={row.key}
            >
              <label className="col-span-2 sm:w-36">
                {copy.weekday}
                <select
                  className="field"
                  value={row.weekday}
                  onChange={(e) => update(row.key, { weekday: Number(e.target.value) })}
                >
                  {weekdays.map((day, i) => (
                    <option key={day} value={i}>
                      {day}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {copy.from}
                <Input
                  required
                  type="time"
                  value={row.start}
                  onChange={(e) => update(row.key, { start: e.target.value })}
                />
              </label>
              <label>
                {copy.until}
                <Input
                  required
                  type="time"
                  value={row.end}
                  onChange={(e) => update(row.key, { end: e.target.value })}
                />
              </label>
              <IconButton
                label={copy.removeHours}
                onClick={() => {
                  setRows(rows.filter((item) => item.key !== row.key));
                  setStatus(undefined);
                }}
              >
                <X aria-hidden className="size-4" />
              </IconButton>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            onClick={() => {
              setRows([
                ...rows,
                {
                  key: next,
                  weekday: ((rows.at(-1)?.weekday ?? -1) + 1) % 7,
                  start: "09:00",
                  end: "17:00",
                },
              ]);
              setNext(next + 1);
              setStatus(undefined);
            }}
          >
            <Plus className="size-4" aria-hidden />
            {copy.addHours}
          </Button>
          <Button disabled={busy} type="submit" variant="primary">
            {copy.save}
          </Button>
        </div>
        {error && <Feedback alert>{copy[error]}</Feedback>}
        {status && <Feedback>{copy[status]}</Feedback>}
      </form>
    </section>
  );
}
