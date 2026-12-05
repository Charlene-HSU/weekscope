import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { SectionShell } from "@/components/layout/section-shell";
import { Button } from "@/components/ui/button";
import { Failure, Feedback, Loading, Modal } from "@/components/ui/shared";
import { Hours } from "@/components/settings-hours";
import { GoogleData } from "@/components/settings-connection";
import { authErrorKey, message, providerNames, useContent, type MessageKey } from "@/content";
import { api, errorKey } from "@/lib/api";
import type { Connection, Provider, Settings } from "@/lib/models";
import { useResource } from "@/lib/resource";
import { useSession } from "@/lib/session";

function initialError(): { provider: Provider | null; key: MessageKey } | null {
  const params = new URLSearchParams(location.search);
  const key = authErrorKey(params.get("auth_error"));
  if (!key) return null;
  const provider = params.get("provider");
  return { provider: provider === "google" || provider === "github" ? provider : null, key };
}
function Methods() {
  const { copy } = useContent();
  const { session, refresh } = useSession();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(initialError);
  async function change(provider: Provider, linked: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (linked) {
        await api(`/auth/identities/${provider}`, { method: "DELETE", csrf: session.csrf_token });
        refresh();
      } else {
        const { url } = await api<{ url: string }>(`/auth/link/${provider}`, {
          method: "POST",
          csrf: session.csrf_token,
        });
        location.assign(url);
      }
    } catch (e) {
      setError({ provider, key: errorKey(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2 className="panel-heading">{copy.signedIn}</h2>
      <p className="mt-2 text-paragraph text-gray">{copy.identityHelp}</p>
      {error && !error.provider && (
        <div className="mt-4">
          <Feedback alert>{copy[error.key]}</Feedback>
        </div>
      )}
      <ul className="mt-4 divide-y divide-rule">
        {(["google", "github"] as const).map((provider) => {
          const linked = session.providers.includes(provider),
            current = session.current_provider === provider;
          const other = session.providers.find((name) => name !== provider);
          return (
            <li key={provider} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold">{providerNames[provider]}</h3>
                  {linked && (
                    <p className="text-body text-gray">{current ? copy.current : copy.linked}</p>
                  )}
                </div>
                {!linked || (!current && session.providers.length > 1) ? (
                  <Button disabled={busy} onClick={() => void change(provider, linked)}>
                    {message(linked ? copy.unlink : copy.link, {
                      provider: providerNames[provider],
                    })}
                  </Button>
                ) : current && other ? (
                  <p className="text-body text-gray">
                    {message(copy.unlinkCurrent, { provider: providerNames[other] })}
                  </p>
                ) : null}
              </div>
              {error?.provider === provider && <Feedback alert>{copy[error.key]}</Feedback>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
function Account() {
  const { copy } = useContent();
  const { session } = useSession();
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<MessageKey>();
  async function finish(remove: boolean) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api(remove ? "/account" : "/auth/signout", {
        method: remove ? "DELETE" : "POST",
        csrf: session.csrf_token,
      });
      location.replace("/");
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2 className="panel-heading">{copy.session}</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void finish(false)}>
          {copy.signOut}
        </Button>
        <Button
          disabled={busy}
          className="text-red"
          onClick={() => {
            setConfirm(true);
            setError(undefined);
          }}
        >
          {copy.deleteAccount}
        </Button>
      </div>
      {!confirm && error && <Feedback alert>{copy[error]}</Feedback>}
      {confirm && (
        <Modal
          title={copy.deleteAccount}
          description={copy.deleteDesc}
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <div className="form">
            <div className="form-actions">
              <Button disabled={busy} onClick={() => setConfirm(false)}>
                {copy.cancel}
              </Button>
              <Button
                disabled={busy}
                className="border-red bg-red text-background"
                onClick={() => void finish(true)}
              >
                {copy.deleteConfirm}
              </Button>
            </div>
            {error && <Feedback alert>{copy[error]}</Feedback>}
          </div>
        </Modal>
      )}
    </section>
  );
}
function SettingsView({ initial, connection }: { initial: Settings; connection: Connection }) {
  const [settings, setSettings] = useState(initial);
  return (
    <>
      <Hours initial={initial} onSaved={setSettings} />
      <GoogleData initial={connection} timezone={settings.timezone} />
      <Methods />
      <Account />
    </>
  );
}
function Page() {
  const { copy } = useContent();
  const load = useCallback(
    (signal: AbortSignal) =>
      Promise.all([
        api<Settings>("/settings", { signal }),
        api<Connection>("/connections/google", { signal }),
      ]),
    [],
  );
  const { resource, reload } = useResource(load);
  return (
    <SectionShell title={copy.settings}>
      {resource.state === "loading" ? (
        <Loading />
      ) : resource.state === "error" ? (
        <Failure error={resource.error} retry={reload} />
      ) : (
        <SettingsView initial={resource.value[0]} connection={resource.value[1]} />
      )}
    </SectionShell>
  );
}
export const Route = createFileRoute("/settings")({ component: Page });
