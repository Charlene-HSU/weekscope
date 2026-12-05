import zhTW from "@fullcalendar/core/locales/zh-tw";
import type { Copy } from "@/content/en";
import { useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGrid from "@fullcalendar/timegrid";
import interaction from "@fullcalendar/interaction";
import luxon from "@fullcalendar/luxon3";
import { CalendarRange } from "lucide-react";
import type { Schedule, PlanTask, Slot } from "@/lib/models";
import { dayAfter, inZone } from "@/lib/time";
import { message, useContent } from "@/content";
import { Button } from "./ui/button";

type Kind = "work" | "busy" | "unknown" | "removed";
interface Entry extends Slot {
  title: string;
  kind: Kind;
  task?: PlanTask;
}
function entries(plan: Schedule, copy: Copy, removed?: Slot): Entry[] {
  return [
    ...plan.busy.map((slot) => ({ ...slot, kind: "busy" as const, title: copy.busy })),
    ...plan.unknown.map((slot) => ({ ...slot, kind: "unknown" as const, title: copy.unknown })),
    ...plan.tasks.flatMap((task) =>
      task.slots.map((slot) => ({ ...slot, kind: "work" as const, title: task.title, task })),
    ),
    ...(removed ? [{ ...removed, kind: "removed" as const, title: copy.unavailableSlot }] : []),
  ].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
function Agenda({
  items,
  plan,
  select,
}: {
  items: Entry[];
  plan: Schedule;
  select?: (slot: Slot) => void;
}) {
  const { copy, dateLabel, slotLabel, duration } = useContent();
  return (
    <ol className="flex flex-col gap-1">
      {Array.from({ length: 7 }, (_, i) => {
        const date = dayAfter(plan.week_start, i),
          day = inZone(date, plan.timezone),
          end = day.plus({ days: 1 });
        const blocks = items.filter(
          (slot) =>
            Date.parse(slot.start) < end.toMillis() && Date.parse(slot.end) > day.toMillis(),
        );
        return (
          <li
            key={date}
            className="rounded-sm border border-rule bg-surface p-4 first:rounded-t-xl last:rounded-b-xl"
          >
            <h3 className="mb-2 font-mono text-body font-bold">{dateLabel(date, plan.timezone)}</h3>
            {blocks.length ? (
              <ul className="flex flex-col gap-2">
                {blocks.map((item, index) => (
                  <li className={"agenda-entry agenda-" + item.kind} key={index}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <strong>{item.title}</strong>
                        <p className="font-mono text-body text-gray">
                          {slotLabel(item, plan.timezone)}
                        </p>
                        {item.task && (
                          <p className="text-body text-gray">
                            {item.task.estimate_minutes === null
                              ? copy.estimateNeeded
                              : message(copy.estimated, {
                                  duration: duration(item.task.estimate_minutes),
                                })}{" "}
                            ·{" "}
                            {item.task.deadline
                              ? message(copy.due, {
                                  date: dateLabel(item.task.deadline, plan.timezone, {
                                    month: "short",
                                    day: "numeric",
                                    hour: "numeric",
                                    minute: "2-digit",
                                  }),
                                })
                              : copy.deadlineNeeded}
                          </p>
                        )}
                      </div>
                      {select && item.kind === "work" && (
                        <Button
                          aria-label={message(copy.selectSlot, {
                            slot: slotLabel(item, plan.timezone),
                          })}
                          onClick={() => select(item)}
                        >
                          {copy.newSimulation}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-gray">{copy.noEvents}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
export function WeekGrid({
  plan,
  removed,
  select,
}: {
  plan: Schedule;
  removed?: Slot;
  select?: (slot: Slot) => void;
}) {
  const { copy, locale } = useContent();
  const kindName = {
    work: copy.manySlots,
    busy: copy.busy,
    unknown: copy.unknown,
    removed: copy.unavailableSlot,
  };
  const items = useMemo(() => entries(plan, copy, removed), [plan, copy, removed]);
  const events = useMemo(
    () => [
      ...plan.working.map((slot) => ({
        ...slot,
        display: "background",
        classNames: ["fc-working"],
      })),
      ...items.map((event, i) => ({
        id: String(i),
        start: event.start,
        end: event.end,
        title: event.title,
        classNames: ["fc-" + event.kind],
      })),
    ],
    [plan.working, items],
  );
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="panel-heading">{removed ? copy.simulated : copy.calendar}</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-2 text-body text-gray">
          {(
            [
              "work",
              "busy",
              ...(removed ? ["removed" as const] : []),
              ...(plan.unknown.length ? ["unknown" as const] : []),
            ] as Kind[]
          ).map((kind) => (
            <li className="flex items-center gap-2" key={kind}>
              <span aria-hidden className={"legend legend-" + kind} />
              {kindName[kind]}
            </li>
          ))}
        </ul>
      </div>
      <div
        className="calendar-host hidden rounded-xl border border-rule bg-surface p-4 md:block"
        aria-label={copy.weekGrid}
      >
        <FullCalendar
          key={plan.week_start + plan.timezone}
          plugins={[timeGrid, interaction, luxon]}
          initialView="timeGridWeek"
          initialDate={plan.week_start}
          timeZone={plan.timezone}
          locale={locale === "zh-TW" ? zhTW : "en"}
          firstDay={1}
          headerToolbar={false}
          allDaySlot={false}
          height="auto"
          expandRows
          slotDuration="01:00:00"
          snapDuration="00:15:00"
          slotLabelInterval="02:00:00"
          slotLabelFormat={{ hour: "numeric", minute: "2-digit", hour12: locale === "en-US" }}
          dayHeaderFormat={{ weekday: "short", day: "numeric", month: "numeric" }}
          nowIndicator
          events={events}
          selectable={!!select}
          select={(info) => {
            select?.({ start: info.start.toISOString(), end: info.end.toISOString() });
            info.view.calendar.unselect();
          }}
          eventClick={(info) => {
            if (
              select &&
              info.event.classNames.includes("fc-work") &&
              info.event.start &&
              info.event.end
            )
              select({ start: info.event.start.toISOString(), end: info.event.end.toISOString() });
          }}
          eventTimeFormat={{ hour: "numeric", minute: "2-digit", hour12: locale === "en-US" }}
          displayEventEnd
          eventMinHeight={15}
        />
      </div>
      <div className="md:hidden">
        <Agenda items={items} plan={plan} select={select} />
      </div>
      <details className="mt-4 hidden md:block">
        <summary className="inline-flex items-center gap-2 rounded-md font-mono text-body text-gray">
          <CalendarRange className="size-4" aria-hidden />
          {copy.dayList}
        </summary>
        <div className="mt-3">
          <Agenda items={items} plan={plan} select={select} />
        </div>
      </details>
    </section>
  );
}
