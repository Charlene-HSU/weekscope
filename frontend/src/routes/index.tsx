import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FlaskConical,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { SectionShell } from "@/components/layout/section-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { Failure, Feedback, IconButton, Loading } from "@/components/ui/shared";
import { Scenario, Comparison } from "@/components/simulation";
import { WeekGrid } from "@/components/week-grid";
import { message, useContent, type MessageKey } from "@/content";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useResource } from "@/lib/resource";
import { dayAfter, inZone, weekStart } from "@/lib/time";
import type { Connection, Schedule, Slot, Simulation } from "@/lib/models";

function Summary({ plan }: { plan: Schedule }) {
  const { copy, duration, slotLabel } = useContent();
  const now = inZone(plan.calculated_at, plan.timezone),
    currentWeek = weekStart(plan.timezone, now) === plan.week_start;
  const first = plan.tasks
    .flatMap((task) => task.slots.map((slot) => ({ task, slot })))
    .filter(
      ({ slot }) =>
        inZone(slot.start, plan.timezone).startOf("day") <= now &&
        inZone(slot.end, plan.timezone) > now,
    )
    .sort((a, b) => Date.parse(a.slot.start) - Date.parse(b.slot.start))[0];
  const risks = plan.tasks.filter((task) => (task.shortfall_minutes ?? 0) > 0);
  const missing = plan.tasks.filter(
    (task) => task.estimate_minutes !== 0 && (task.estimate_minutes === null || !task.deadline),
  ).length;
  return (
    <div className="grid gap-1 md:grid-cols-2">
      <section className="summary-left">
        <h2 className="flex items-center gap-2 font-mono text-body font-bold text-green">
          <Clock3 className="size-4" aria-hidden />
          {copy.nextWork}
        </h2>
        {first && currentWeek ? (
          <>
            <p className="mt-3 text-h2 font-bold">{first.task.title}</p>
            <p className="mt-1 font-mono text-body text-gray">
              {slotLabel(first.slot, plan.timezone)}
            </p>
          </>
        ) : (
          <p className="mt-3 text-paragraph">{currentWeek ? copy.noWork : copy.otherWeek}</p>
        )}
      </section>
      <section className="summary-right">
        <h2 className="flex items-center gap-2 font-mono text-body font-bold text-yellow">
          <TriangleAlert className="size-4" aria-hidden />
          {copy.risk}
        </h2>
        {risks.length ? (
          <ul className="mt-3 flex flex-col gap-2">
            {risks.map((task) => (
              <li key={task.id}>
                <strong>{task.title}</strong>
                <p className="text-body text-yellow">
                  {message(copy.short, { duration: duration(task.shortfall_minutes!) })}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-paragraph">{copy.onTrack}</p>
        )}
        {missing > 0 && (
          <Link
            className={buttonVariants({
              variant: "ghost",
              className: "mt-2 h-auto gap-1 p-0 text-body text-blue",
            })}
            to="/tasks"
          >
            {missing === 1
              ? copy.oneTaskNeedsDetails
              : message(copy.tasksNeedDetails, { count: missing })}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </section>
    </div>
  );
}
function TaskOutcomes({ plan }: { plan: Schedule }) {
  const { copy, duration, dateLabel } = useContent();
  if (!plan.tasks.length)
    return (
      <div className="panel">
        <p>{copy.emptyTasks}</p>
        <Link className={buttonVariants({ className: "mt-3" })} to="/tasks">
          {copy.openTasks}
        </Link>
      </div>
    );
  return (
    <section>
      <h2 className="panel-heading mb-4">{copy.taskSchedule}</h2>
      <ul className="grid gap-1">
        {plan.tasks.map((task) => (
          <li
            key={task.id}
            className="rounded-sm border border-rule bg-surface p-4 first:rounded-t-xl last:rounded-b-xl"
          >
            <h3 className="font-bold">{task.title}</h3>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-body text-gray">
              <span className={task.estimate_minutes === null ? "text-yellow" : ""}>
                {task.estimate_minutes === null
                  ? copy.estimateNeeded
                  : message(copy.estimated, { duration: duration(task.estimate_minutes) })}
              </span>
              <span className={!task.deadline ? "text-yellow" : ""}>
                {task.deadline
                  ? message(copy.due, {
                      date: dateLabel(task.deadline, plan.timezone, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      }),
                    })
                  : copy.deadlineNeeded}
              </span>
            </div>
            {(task.shortfall_minutes ?? 0) > 0 ? (
              <p className="mt-2 text-body text-yellow">
                {message(copy.short, { duration: duration(task.shortfall_minutes!) })}
              </p>
            ) : task.shortfall_minutes === null &&
              task.remaining_minutes !== null &&
              task.deadline &&
              inZone(task.deadline, plan.timezone) >=
                inZone(plan.week_start, plan.timezone).plus({ weeks: 1 }) ? (
              <p className="mt-2 text-body text-gray">
                {message(copy.later, { duration: duration(task.remaining_minutes) })}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
function View({
  baseline,
  connection,
  onWeek,
  onReload,
  onSync,
}: {
  baseline: Schedule;
  connection: Connection;
  onWeek: (week: string) => void;
  onReload: () => void;
  onSync: (error?: MessageKey) => void;
}) {
  const { copy, dateLabel } = useContent();
  const { session } = useSession();
  const [selection, setSelection] = useState<Slot | null | undefined>(undefined),
    [result, setResult] = useState<{ sim: Simulation; removed: Slot } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const plan = result?.sim.schedule ?? baseline,
    zone = baseline.timezone;
  useEffect(() => {
    if (!result) return;
    // The dialog releases its focus trap before focusing the newly mounted result.
    const frame = requestAnimationFrame(() =>
      document.getElementById("comparison-heading")?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [result]);
  async function sync() {
    if (syncing) return;
    setSyncing(true);

    try {
      const synced = await api<Connection>("/connections/google/sync", {
        method: "POST",
        csrf: session.csrf_token,
        body: { week_start: baseline.week_start },
      });
      onSync(
        synced.status === "ready"
          ? undefined
          : synced.status === "reauthorize"
            ? "reauthorize"
            : "incomplete",
      );
    } catch {
      // Re-read the snapshot even on failure: the attempted interval may now be unknown.
      onSync("incomplete");
    } finally {
      setSyncing(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-lead font-bold">
            {message(copy.chosenWeek, {
              date: dateLabel(baseline.week_start, zone, {
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
            })}
          </p>
          <p className="font-mono text-body text-gray">{message(copy.weekIn, { zone })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <IconButton
            label={copy.prevWeek}
            onClick={() => onWeek(dayAfter(baseline.week_start, -7))}
          >
            <ChevronLeft aria-hidden className="size-4" />
          </IconButton>
          <Button
            onClick={() => {
              const current = weekStart(zone);
              if (current === baseline.week_start) onReload();
              else onWeek(current);
            }}
          >
            {copy.today}
          </Button>
          <IconButton
            label={copy.nextWeek}
            onClick={() => onWeek(dayAfter(baseline.week_start, 7))}
          >
            <ChevronRight aria-hidden className="size-4" />
          </IconButton>
          {result ? (
            <Button variant="primary" onClick={() => setResult(null)}>
              {copy.exit}
            </Button>
          ) : (
            <Button variant="primary" onClick={() => setSelection(null)}>
              <FlaskConical aria-hidden className="size-4" />
              {copy.newSimulation}
            </Button>
          )}
        </div>
      </div>
      {connection.connected && !result && (
        <aside className="panel flex flex-wrap items-center justify-between gap-3">
          <div>
            {plan.unknown.length > 0 && (
              <p className="text-body text-yellow">{copy.unknownWarning}</p>
            )}
            {connection.status === "reauthorize" && (
              <p className="text-body text-yellow">{copy.reauthorize}</p>
            )}
            <p className="mt-1 text-body text-gray">
              {connection.last_successful_sync
                ? message(copy.lastSync, {
                    time: dateLabel(connection.last_successful_sync, zone, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }),
                  })
                : copy.neverSync}
            </p>
          </div>
          {connection.status === "reauthorize" ? (
            <Link className={buttonVariants()} to="/settings">
              {copy.reconnect}
            </Link>
          ) : (
            <Button disabled={syncing} onClick={() => void sync()}>
              <RefreshCw className="size-4" aria-hidden />
              {copy.syncWeek}
            </Button>
          )}
        </aside>
      )}
      {result ? (
        <Comparison result={result.sim} removed={result.removed} />
      ) : (
        <Summary plan={plan} />
      )}
      <WeekGrid plan={plan} select={result ? undefined : setSelection} removed={result?.removed} />
      <TaskOutcomes plan={plan} />
      {selection !== undefined && (
        <Scenario
          baseline={baseline}
          selection={selection}
          onClose={() => setSelection(undefined)}
          onResult={(sim, removed) => {
            setSelection(undefined);
            setResult({ sim, removed });
          }}
        />
      )}
    </>
  );
}
function Page() {
  const { copy } = useContent();
  const { session } = useSession();
  const [week, setWeek] = useState<string>();
  const [syncError, setSyncError] = useState<MessageKey>();
  const load = useCallback(
    (signal: AbortSignal) =>
      Promise.all([
        api<Schedule>("/schedules", {
          method: "POST",
          csrf: session.csrf_token,
          body: week ? { week_start: week } : {},
          signal,
        }),
        api<Connection>("/connections/google", { signal }),
      ]),
    [session.csrf_token, week],
  );
  const { resource, reload } = useResource(load);
  return (
    <SectionShell title={copy.week}>
      {syncError && <Feedback alert>{copy[syncError]}</Feedback>}
      {resource.state === "loading" ? (
        <Loading />
      ) : resource.state === "error" ? (
        <Failure error={resource.error} retry={reload} />
      ) : (
        <View
          key={resource.value[0].snapshot_id}
          baseline={resource.value[0]}
          connection={resource.value[1]}
          onWeek={(next) => {
            setSyncError(undefined);
            setWeek(next);
          }}
          onSync={(error) => {
            setSyncError(error);
            reload();
          }}
          onReload={reload}
        />
      )}
    </SectionShell>
  );
}
export const Route = createFileRoute("/")({ component: Page });
