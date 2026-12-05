import { createRootRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";
import { SessionContext } from "@/lib/session";
import { api, HttpError } from "@/lib/api";
import type { Session } from "@/lib/models";
import { useResource } from "@/lib/resource";
import { SectionShell } from "@/components/layout/section-shell";
import { Nav } from "@/components/layout/nav";
import { SignIn } from "@/components/sign-in";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Failure, Loading } from "@/components/ui/shared";
import { buttonVariants } from "@/components/ui/button";
import { copy } from "@/content/en";
function NotFound() {
  return (
    <SectionShell title={copy.notFound}>
      <p>{copy.notFoundBody}</p>
      <div>
        <Link to="/" className={buttonVariants()}>
          {copy.back}
        </Link>
      </div>
    </SectionShell>
  );
}
function Root() {
  const path = useLocation({ select: (loc) => loc.pathname });
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      return await api<Session>("/session", { signal });
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) return null;
      throw error;
    }
  }, []);
  const { resource, reload } = useResource(load);
  useEffect(() => {
    window.addEventListener("weekscope-session-ended", reload);
    return () => window.removeEventListener("weekscope-session-ended", reload);
  }, [reload]);
  // Revalidate private state when a browser restores the tab from the back/forward cache.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [reload]);
  const session = resource.state === "ready" ? resource.value : null;
  const known = ["/", "/tasks", "/settings"].includes(path.replace(/\/$/, "") || "/");
  return (
    <TooltipProvider>
      <Nav signedIn={!!session} />
      <main id="main" tabIndex={-1}>
        {!known ? (
          <NotFound />
        ) : resource.state === "loading" ? (
          <SectionShell title={copy.brand}>
            <Loading />
          </SectionShell>
        ) : resource.state === "error" ? (
          <SectionShell title={copy.brand}>
            <Failure error={resource.error} retry={reload} />
          </SectionShell>
        ) : !session ? (
          <SignIn />
        ) : (
          <SessionContext.Provider value={{ session, refresh: reload }} key={session.user_id}>
            <Outlet />
          </SessionContext.Provider>
        )}
      </main>
    </TooltipProvider>
  );
}
export const Route = createRootRoute({ component: Root, notFoundComponent: NotFound });
