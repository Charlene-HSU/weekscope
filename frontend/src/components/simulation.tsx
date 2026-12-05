import { useState, type FormEvent } from "react";
import { LocalTimeInput } from "./ui/local-time";
import { Button } from "./ui/button";
import { Modal, Feedback } from "./ui/shared";
import { message, useContent, type MessageKey } from "@/content";
import { api, errorKey } from "@/lib/api";
import { useSession } from "@/lib/session";
import { inZone, instant, localTime, scenarioRequest } from "@/lib/time";
import type { Change, Schedule, Simulation, Slot } from "@/lib/models";

function initialSlot(schedule: Schedule) {
  const first = schedule.tasks
    .flatMap((task) => task.slots)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  if (first) return first;
  const start = inZone(schedule.week_start, schedule.timezone).set({ hour: 9 });
  return { start: start.toISO()!, end: start.plus({ hours: 1 }).toISO()! };
}
export function Scenario({
  baseline,
  selection,
  onClose,
  onResult,
}: {
  baseline: Schedule;
  selection: Slot | null;
  onClose: () => void;
  onResult: (result: Simulation, slot: Slot) => void;
}) {
  const { copy } = useContent();
  const { session } = useSession();
  const initial = selection ?? initialSlot(baseline);
  const [start, setStart] = useState(localTime(initial.start, baseline.timezone)),
    [end, setEnd] = useState(localTime(initial.end, baseline.timezone));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageKey>();
  async function simulate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const first = instant(start.local, baseline.timezone, start.offset);
    const last = instant(end.local, baseline.timezone, end.offset);
    if (!first || !last) {
      setError("invalidTime");
      return;
    }
    const slot = { start: first, end: last },
      request = scenarioRequest(baseline, slot);
    if (!request) {
      setError("badSlot");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await api<Simulation>("/simulations", {
        method: "POST",
        csrf: session.csrf_token,
        body: request,
      });
      onResult(result, slot);
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={copy.scenarioDialog}
      finalFocus={() => document.getElementById("comparison-heading") ?? true}
      description={message(copy.scenarioDesc, { zone: baseline.timezone })}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form className="form" onSubmit={simulate}>
        <LocalTimeInput
          label={copy.start}
          zone={baseline.timezone}
          value={start}
          onChange={setStart}
          required
        />
        <LocalTimeInput
          label={copy.end}
          zone={baseline.timezone}
          value={end}
          onChange={setEnd}
          required
        />
        {error && <Feedback alert>{copy[error]}</Feedback>}
        <div className="form-actions">
          <Button disabled={busy} onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button disabled={busy} variant="primary" type="submit">
            {copy.simulate}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function Outcome({
  slots,
  shortfall,
  zone,
}: {
  slots: Slot[];
  shortfall: number | null;
  zone: string;
}) {
  const { copy, slotLabel, duration } = useContent();
  return (
    <>
      {slots.length ? (
        <ul className="flex flex-col gap-1 font-mono text-body">
          {slots.map((slot) => (
            <li key={slot.start}>{slotLabel(slot, zone)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-gray">{copy.noSlots}</p>
      )}
      <p className={shortfall ? "mt-2 text-body text-yellow" : "mt-2 text-body text-gray"}>
        {shortfall === null
          ? copy.horizon
          : shortfall === 0
            ? copy.noShortfall
            : message(copy.short, { duration: duration(shortfall) })}
      </p>
    </>
  );
}
function Side({ change, original, zone }: { change: Change; original: boolean; zone: string }) {
  const { copy } = useContent();
  return (
    <section className={original ? "compare-left" : "compare-right"}>
      <h4 className="mb-3 font-mono text-body font-bold">
        {original ? copy.baseline : copy.simulated}
      </h4>
      <Outcome
        slots={original ? change.original_slots : change.new_slots}
        shortfall={original ? change.original_shortfall_minutes : change.new_shortfall_minutes}
        zone={zone}
      />
    </section>
  );
}
export function Comparison({ result, removed }: { result: Simulation; removed: Slot }) {
  const { copy, slotLabel, duration } = useContent();
  const zone = result.schedule.timezone;
  return (
    <section aria-label={copy.compare} className="panel">
      <h2 tabIndex={-1} id="comparison-heading" className="panel-heading">
        {copy.simulation}
      </h2>
      <p className="mt-2 font-mono text-body text-yellow">
        {message(copy.removed, { slot: slotLabel(removed, zone) })}
      </p>
      {result.changes.length ? (
        <ul className="mt-5 flex flex-col gap-6">
          {result.changes.map((change) => (
            <li key={change.id}>
              <h3 className="mb-2 text-lead font-bold">{change.title}</h3>
              <div className="grid gap-1 md:grid-cols-2">
                <Side change={change} original zone={zone} />
                <Side change={change} original={false} zone={zone} />
              </div>
              {change.shortfall_delta_minutes !== null && (
                <p className="mt-2 text-body text-gray">
                  {change.shortfall_delta_minutes === 0
                    ? copy.sameShort
                    : message(
                        change.shortfall_delta_minutes > 0 ? copy.extraShort : copy.lessShort,
                        { duration: duration(Math.abs(change.shortfall_delta_minutes)) },
                      )}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4">{copy.noChanges}</p>
      )}
    </section>
  );
}
