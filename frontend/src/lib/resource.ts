import { useCallback, useEffect, useState } from "react";
export type Resource<T> =
  { state: "loading" } | { state: "error"; error: unknown } | { state: "ready"; value: T };
/** A new key clears stale data before render; late responses cannot replace the active week. */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    load: typeof load;
    revision: number;
    resource: Resource<T>;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted)
          setResult({ load, revision, resource: { state: "ready", value } });
      },
      (error) => {
        if (!controller.signal.aborted)
          setResult({ load, revision, resource: { state: "error", error } });
      },
    );
    return () => controller.abort();
  }, [load, revision]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const resource: Resource<T> =
    result?.load === load && result.revision === revision ? result.resource : { state: "loading" };
  return { resource, reload };
}
