import type { MessageKey } from "@/content";
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}
export async function api<T>(
  path: string,
  options: {
    method?: "POST" | "PATCH" | "PUT" | "DELETE";
    csrf?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.csrf) headers.set("X-CSRF-Token", options.csrf);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch("/api" + path, {
    method: options.method ?? "GET",
    headers,
    credentials: "same-origin",
    cache: "no-store",
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
  if (!response.ok) {
    if (response.status === 401 && path !== "/session")
      window.dispatchEvent(new Event("weekscope-session-ended"));
    throw new HttpError(response.status);
  }
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

const errors: Record<number, MessageKey> = {
  403: "denied",
  404: "missing",
  409: "conflict",
  422: "invalid",
  502: "unavailable",
  503: "unavailable",
};

export function errorKey(error: unknown): MessageKey {
  return error instanceof HttpError ? (errors[error.status] ?? "offline") : "offline";
}
