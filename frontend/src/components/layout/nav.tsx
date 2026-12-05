import { Link, useNavigate } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { CalendarRange, ListChecks, Settings2, Menu, Languages } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  MenuRoot,
  MenuTrigger,
  MenuPortal,
  MenuPositioner,
  MenuPopup,
  MenuItem,
} from "@/components/ui/menu";
import { useContent, languages, type Locale } from "@/content";
import { cn } from "@/lib/utils";
const links = [
  { to: "/", label: "calendar", icon: CalendarRange },
  { to: "/tasks", label: "tasks", icon: ListChecks },
  { to: "/settings", label: "settings", icon: Settings2 },
] as const;
export function Nav({
  signedIn,
  changeLanguage,
}: {
  signedIn: boolean;
  changeLanguage: (locale: Locale) => void;
}) {
  const { locale, copy } = useContent();
  const other = languages[locale === "en-US" ? "zh-TW" : "en-US"];
  const switchProps = {
    lang: other.locale,
    "aria-label": other.copy.switchLanguage,
    onClick: () => changeLanguage(other.locale),
  };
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
            "gap-2 rounded-full px-1 text-lead text-foreground md:px-3",
          )}
        >
          <CalendarRange aria-hidden className="size-5 text-green" />
          {copy.brand}
        </a>
        <div className="flex items-center gap-1">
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
                    {copy[label]}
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
                            {copy[label]}
                          </MenuItem>
                        ))}
                        <MenuItem {...switchProps}>
                          <Languages aria-hidden className="size-4" />
                          {other.copy.language}
                        </MenuItem>
                      </MenuPopup>
                    </MenuPositioner>
                  </MenuPortal>
                </MenuRoot>
              </div>
            </>
          ) : (
            <span
              className="hidden px-3 font-mono text-body text-green md:inline"
              aria-current="page"
            >
              {copy.signIn}
            </span>
          )}
          <Button
            {...switchProps}
            variant="ghost"
            className={cn("rounded-full px-2 md:px-3", signedIn && "hidden md:inline-flex")}
          >
            <Languages aria-hidden className="hidden size-4 md:block" />
            {other.copy.language}
          </Button>
        </div>
      </div>
    </header>
  );
}
