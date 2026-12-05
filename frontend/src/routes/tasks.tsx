import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useState, type FormEvent } from "react";
import { Plus, Pencil, ListChecks } from "lucide-react";
import { LocalTimeInput } from "@/components/ui/local-time";
import { SectionShell } from "@/components/layout/section-shell";
import { Button } from "@/components/ui/button";
import { Failure, Feedback, Input, Loading, Modal } from "@/components/ui/shared";
import { message, useContent, type MessageKey } from "@/content";
import { api, errorKey } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useResource } from "@/lib/resource";
import { localTime, instant } from "@/lib/time";
import type { Settings, Task } from "@/lib/models";

function EditTask({
  task,
  timezone,
  onClose,
  onSaved,
}: {
  task: Task | null;
  timezone: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { copy } = useContent();
  const { session } = useSession();
  const [name, setName] = useState(task?.title ?? ""),
    [effort, setEffort] = useState(String(task?.remaining_minutes ?? "")),
    [deadline, setDeadline] = useState(localTime(task?.deadline ?? null, timezone));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageKey>();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const at = deadline.local ? instant(deadline.local, timezone, deadline.offset) : null;
    if (deadline.local && !at) {
      setError("invalidTime");
      return;
    }
    if (!task && !name.trim()) {
      setError("invalid");
      return;
    }
    const remaining = effort === "" ? null : Number(effort);
    const original = localTime(task?.deadline ?? null, timezone);
    const deadlineChanged =
      deadline.local !== original.local ||
      (deadline.local &&
        instant(deadline.local, timezone, deadline.offset) !==
          instant(original.local, timezone, original.offset));
    const fields: Partial<Pick<Task, "title" | "remaining_minutes" | "deadline">> = {};
    if (!task) fields.title = name.trim();
    if (!task || remaining !== task.remaining_minutes) fields.remaining_minutes = remaining;
    if (!task || deadlineChanged) fields.deadline = at;
    setBusy(true);
    setError(undefined);
    try {
      await api<Task>(task ? `/tasks/${task.id}` : "/tasks", {
        method: task ? "PATCH" : "POST",
        csrf: session.csrf_token,
        body: fields,
      });
      onSaved();
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={task ? task.title : copy.addTask}
      description={copy.taskDescription}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={submit} className="form">
        {!task && (
          <label>
            {copy.taskName}
            <Input
              autoFocus
              value={name}
              required
              maxLength={4096}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <label>
          {copy.effort}
          <Input
            type="number"
            min={0}
            max={2147483647}
            step={1}
            value={effort}
            onChange={(e) => setEffort(e.target.value)}
            placeholder={copy.optional}
          />
        </label>
        <LocalTimeInput
          label={copy.deadline}
          zone={timezone}
          value={deadline}
          onChange={setDeadline}
        />
        <p className="text-body text-gray">{message(copy.weekIn, { zone: timezone })}</p>
        {error && <Feedback alert>{copy[error]}</Feedback>}
        <div className="form-actions">
          <Button disabled={busy} onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {task ? copy.save : copy.add}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function Tasks() {
  const { copy, duration, dateLabel } = useContent();
  const { session } = useSession();
  const [editing, setEditing] = useState<Task | null | undefined>(undefined),
    [saved, setSaved] = useState(false);
  const load = useCallback(
    (signal: AbortSignal) =>
      Promise.all([api<Task[]>("/tasks", { signal }), api<Settings>("/settings", { signal })]),
    [],
  );
  const { resource, reload } = useResource(load);
  return (
    <SectionShell
      title={copy.tasks}
      headerRight={
        <Button
          variant="primary"
          disabled={resource.state !== "ready"}
          onClick={() => {
            setSaved(false);
            setEditing(null);
          }}
        >
          <Plus aria-hidden className="size-4" />
          {copy.addTask}
        </Button>
      }
    >
      {saved && <Feedback>{copy.saved}</Feedback>}
      {resource.state === "loading" ? (
        <Loading />
      ) : resource.state === "error" ? (
        <Failure error={resource.error} retry={reload} />
      ) : (
        <>
          {!resource.value[0].length ? (
            <div className="panel flex items-start gap-4">
              <ListChecks aria-hidden className="size-6 shrink-0 text-green" />
              <p>{copy.emptyTasks}</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-1">
              {resource.value[0].map((task) => (
                <li
                  key={task.id}
                  className="panel flex flex-wrap items-start justify-between gap-4 rounded-sm first:rounded-t-xl last:rounded-b-xl"
                >
                  <div className="min-w-0 flex-1">
                    <h2 className="text-h2 font-bold">{task.title}</h2>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono text-body">
                      <span
                        className={task.remaining_minutes === null ? "text-yellow" : "text-gray"}
                      >
                        {task.remaining_minutes === null
                          ? copy.estimateNeeded
                          : task.remaining_minutes === 0
                            ? copy.completed
                            : message(copy.estimated, {
                                duration: duration(task.remaining_minutes),
                              })}
                      </span>
                      <span className={task.deadline ? "text-gray" : "text-yellow"}>
                        {task.deadline
                          ? message(copy.due, {
                              date: dateLabel(task.deadline, resource.value[1].timezone, {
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
                    {task.scheduled_date && (
                      <p className="mt-1 text-body text-gray">
                        {message(copy.scheduled, {
                          date: dateLabel(task.scheduled_date, resource.value[1].timezone),
                        })}
                      </p>
                    )}
                  </div>
                  <Button
                    onClick={() => {
                      setSaved(false);
                      setEditing(task);
                    }}
                  >
                    <Pencil aria-hidden className="size-4" />
                    {copy.edit}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {editing !== undefined && (
            <EditTask
              key={editing?.id ?? session.user_id}
              task={editing}
              timezone={resource.value[1].timezone}
              onClose={() => setEditing(undefined)}
              onSaved={() => {
                setEditing(undefined);
                setSaved(true);
                reload();
              }}
            />
          )}
        </>
      )}
    </SectionShell>
  );
}
export const Route = createFileRoute("/tasks")({ component: Tasks });
