import { useState } from "react";
import { Link2, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { Feedback } from "./ui/shared";
import { message, connectionKey, useContent, type MessageKey } from "@/content";
import { api, errorKey } from "@/lib/api";
import type { Connection } from "@/lib/models";
import { useSession } from "@/lib/session";
import { weekStart } from "@/lib/time";
function visibleSelection(connection: Connection) {
  const available = new Set(connection.calendars.map((calendar) => calendar.id));
  return connection.selected_calendar_ids.filter((id) => available.has(id));
}
export function GoogleData({ initial, timezone }: { initial: Connection; timezone: string }) {
  const { copy, dateLabel } = useContent();
  const { session } = useSession();
  const [data, setData] = useState(initial),
    [selected, setSelected] = useState(() => visibleSelection(initial));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageKey>(),
    [saved, setSaved] = useState<MessageKey>();
  const [callback, setCallback] = useState(() =>
    new URLSearchParams(location.search).get("connection"),
  );
  function apply(value: Connection) {
    setData(value);
    setSelected(visibleSelection(value));
  }
  async function action(type: "connect" | "disconnect" | "sync" | "calendars") {
    if (busy) return;
    setBusy(true);
    setCallback(null);
    setError(undefined);
    setSaved(undefined);
    const opts = { csrf: session.csrf_token };
    try {
      if (type === "connect") {
        const { url } = await api<{ url: string }>("/connections/google/start", {
          ...opts,
          method: "POST",
        });
        location.assign(url);
        return;
      } else if (type === "disconnect") {
        await api("/connections/google", { ...opts, method: "DELETE" });
        apply(await api<Connection>("/connections/google"));
      } else if (type === "sync") {
        const result = await api<Connection>("/connections/google/sync", {
          ...opts,
          method: "POST",
          body: { week_start: weekStart(timezone) },
        });
        apply(result);
        if (result.status === "ready") setSaved("synced");
        return;
      } else {
        apply(
          await api<Connection>("/connections/google/calendars", {
            ...opts,
            method: "PUT",
            body: { calendar_ids: selected },
          }),
        );
      }
      setSaved("saved");
    } catch (e) {
      setError(type === "sync" ? "incomplete" : errorKey(e));
      if (type === "sync") {
        try {
          apply(await api<Connection>("/connections/google"));
        } catch {
          /* Keep the last visible successful sync. */
        }
      }
    } finally {
      setBusy(false);
    }
  }
  const stateText = {
    disconnected: copy.disconnected,
    pending: copy.pending,
    ready: copy.connected,
    incomplete: copy.incomplete,
    reauthorize: copy.reauthorize,
  }[data.status];
  return (
    <section className="panel">
      <h2 className="panel-heading">{copy.connection}</h2>
      <p className="mt-2 text-paragraph text-gray">{copy.connectHelp}</p>
      <div className="mt-4 flex flex-col gap-3">
        <p
          role={data.status === "incomplete" || data.status === "reauthorize" ? "alert" : "status"}
          className={
            data.status === "ready"
              ? "font-mono text-body text-green"
              : data.status === "incomplete" || data.status === "reauthorize"
                ? "text-body text-yellow"
                : "text-body text-gray"
          }
        >
          {stateText}
        </p>
        {callback && (
          <Feedback alert={callback !== "connected"}>{copy[connectionKey(callback)]}</Feedback>
        )}
        {data.connected && (
          <p className="font-mono text-body text-gray">
            {data.last_successful_sync
              ? message(copy.lastSync, {
                  time: dateLabel(data.last_successful_sync, timezone, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  }),
                })
              : copy.neverSync}
          </p>
        )}
        {data.connected && data.status !== "reauthorize" && (
          <fieldset className="rounded-md border border-rule p-4">
            <legend className="px-2 text-body font-bold">{copy.calendars}</legend>
            {visibleSelection(data).length !== data.selected_calendar_ids.length && (
              <p className="mb-3 text-body text-yellow">{copy.calendarsRemoved}</p>
            )}
            <div className="mb-3 flex flex-col gap-2">
              {data.calendars.length ? (
                data.calendars.map((cal) => (
                  <label className="flex-row items-center gap-3 font-normal" key={cal.id}>
                    <input
                      type="checkbox"
                      className="size-4 accent-green"
                      checked={selected.includes(cal.id)}
                      onChange={(e) => {
                        setSelected(
                          e.target.checked
                            ? [...selected, cal.id]
                            : selected.filter((id) => id !== cal.id),
                        );
                        setSaved(undefined);
                      }}
                    />
                    {cal.name}
                  </label>
                ))
              ) : (
                <p className="text-body text-gray">{copy.noCalendars}</p>
              )}
            </div>
            <Button onClick={() => void action("calendars")} disabled={busy}>
              {copy.saveCalendars}
            </Button>
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          {!data.connected || data.status === "reauthorize" ? (
            <Button variant="primary" disabled={busy} onClick={() => void action("connect")}>
              <Link2 className="size-4" aria-hidden />
              {data.connected ? copy.reconnect : copy.connect}
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => void action("sync")}>
              <RefreshCw className="size-4" aria-hidden />
              {copy.sync}
            </Button>
          )}
          {data.connected && (
            <Button disabled={busy} onClick={() => void action("disconnect")}>
              {copy.disconnect}
            </Button>
          )}
        </div>
        {busy && (
          <p role="status" className="text-body text-gray">
            {copy.busyState}
          </p>
        )}
        {error && <Feedback alert>{copy[error]}</Feedback>}
        {saved && <Feedback>{copy[saved]}</Feedback>}
      </div>
    </section>
  );
}
