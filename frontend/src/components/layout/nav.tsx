import { Link, useNavigate } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { CalendarRange, ListChecks, Settings2, Menu } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  MenuRoot,
  MenuTrigger,
  MenuPortal,
  MenuPositioner,
  MenuPopup,
  MenuItem,
} from "@/components/ui/menu";
import { copy } from "@/content/en";
import { cn } from "@/lib/utils";
const links = [
  { to: "/", label: copy.calendar, icon: CalendarRange },
  { to: "/tasks", label: copy.tasks, icon: ListChecks },
  { to: "/settings", label: copy.settings, icon: Settings2 },
] as const;
export function Nav({ signedIn }: { signedIn: boolean }) {
  const navigate = useNavigate();
  // The brand is a plain anchor: a router Link would also mark it aria-current="page" on "/",
  // duplicating the Calendar link that identifies the current page.
  function home(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    void navigate({ to: "/" });
  }
  return (
    <header className="fixed inset-x-0 top-0 z-40 px-6 pt-4">
      <a href="#main" className="skip-link">
        {copy.skip}
      </a>
      <div className="mx-auto flex h-control-lg max-w-content items-center justify-between gap-3 rounded-full border border-rule bg-black/35 px-4 backdrop-blur-md">
        <a
          href="/"
          onClick={home}
          aria-label={copy.home}
          className={cn(
            buttonVariants({ variant: "ghost" }),
            "gap-2 rounded-full px-3 text-lead text-foreground",
          )}
        >
          <CalendarRange aria-hidden className="size-5 text-green" />
          {copy.brand}
        </a>
        {signedIn ? (
          <>
            <nav aria-label={copy.navigation} className="hidden gap-1 md:flex">
              {links.map(({ to, label, icon: Icon }) => (
                <Link
                  key={to}
                  to={to}
                  activeOptions={{ exact: true }}
                  activeProps={{ "aria-current": "page" }}
                  className={cn(
                    buttonVariants({ variant: "ghost" }),
                    "rounded-full px-3 data-[status=active]:bg-surface data-[status=active]:text-green",
                  )}
                >
                  <Icon aria-hidden className="size-4" />
                  {label}
                </Link>
              ))}
            </nav>
            <div className="md:hidden">
              <MenuRoot>
                <MenuTrigger className="w-auto gap-2 px-3">
                  <Menu aria-hidden className="size-4" />
                  {copy.menu}
                </MenuTrigger>
                <MenuPortal>
                  <MenuPositioner>
                    <MenuPopup>
                      {links.map(({ to, label, icon: Icon }) => (
                        <MenuItem
                          key={to}
                          render={
                            <Link
                              to={to}
                              activeOptions={{ exact: true }}
                              activeProps={{ "aria-current": "page" }}
                              className="data-[status=active]:text-green"
                            />
                          }
                        >
                          <Icon aria-hidden className="size-4" />
                          {label}
                        </MenuItem>
                      ))}
                    </MenuPopup>
                  </MenuPositioner>
                </MenuPortal>
              </MenuRoot>
            </div>
          </>
        ) : (
          <span className="px-3 font-mono text-body text-green" aria-current="page">
            {copy.signIn}
          </span>
        )}
      </div>
    </header>
  );
}
