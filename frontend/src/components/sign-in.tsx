import { DateTime } from "luxon";
import { CalendarDays } from "lucide-react";
import { SectionShell } from "./layout/section-shell";
import { buttonVariants } from "./ui/button";
import { Feedback } from "./ui/shared";
import { authErrorKey, useContent } from "@/content";
import { cn } from "@/lib/utils";
import google from "@/assets/google.png";
import github from "@/assets/github.svg";
function Month() {
  const { locale } = useContent();
  const today = DateTime.local().setLocale(locale),
    monday = today.startOf("month").startOf("week"),
    last = today.endOf("month").endOf("week");
  const days = Array.from(
    { length: Math.round(last.startOf("day").diff(monday, "days").days) + 1 },
    (_, i) => monday.plus({ days: i }),
  );
  return (
    <aside
      aria-label={today.toLocaleString({ month: "long", year: "numeric" })}
      className="rounded-xl rounded-t-sm border border-rule bg-surface p-6 md:rounded-l-sm md:rounded-r-xl md:p-8"
    >
      <div className="mb-6 flex items-center justify-between gap-3">
        <h2 className="font-mono text-h2 font-bold">
          {today.toLocaleString({ month: "long", year: "numeric" })}
        </h2>
        <CalendarDays className="size-5 text-green" aria-hidden />
      </div>
      <div
        aria-hidden
        className="grid grid-cols-7 border-b border-rule pb-2 text-center font-mono text-caption text-gray"
      >
        {days.slice(0, 7).map((day) => (
          <span key={day.weekday}>
            {locale === "zh-TW"
              ? day.toLocaleString({ weekday: "narrow" })
              : day.toLocaleString({ weekday: "short" }).slice(0, 2)}
          </span>
        ))}
      </div>
      <ol className="mt-2 grid grid-cols-7 gap-y-1 text-center font-mono text-body">
        {days.map((day) => {
          const isToday = day.hasSame(today, "day");
          return (
            <li
              key={day.toISODate()}
              className={cn("flex justify-center", day.month !== today.month && "text-gray")}
            >
              <time
                dateTime={day.toISODate()!}
                aria-current={isToday ? "date" : undefined}
                aria-label={day.toLocaleString(DateTime.DATE_FULL)}
                className={cn(
                  "flex size-8 items-center justify-center rounded-md",
                  isToday && "bg-green font-bold text-black",
                )}
              >
                {day.day}
              </time>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
export function SignIn() {
  const { copy } = useContent();
  const error = authErrorKey(new URLSearchParams(location.search).get("auth_error"));
  return (
    <SectionShell title={copy.signInHeading}>
      <p className="max-w-prose text-lead text-gray">{copy.signInIntro}</p>
      <div className="grid gap-1 md:grid-cols-2">
        <div className="flex flex-col justify-center gap-4 rounded-xl rounded-b-sm border border-rule bg-surface p-6 md:rounded-l-xl md:rounded-r-sm md:p-8">
          <h2 className="font-mono text-h2 font-bold">{copy.signIn}</h2>
          <p className="text-paragraph text-gray">{copy.signInDescription}</p>
          <div className="flex flex-col gap-2">
            {(["google", "github"] as const).map((provider) => (
              <a
                key={provider}
                href={`/api/auth/${provider}/start`}
                className={buttonVariants({
                  variant: "outline",
                  className: "border-gray font-sans font-normal",
                })}
              >
                <img src={provider === "google" ? google : github} alt="" width="20" height="20" />
                {copy[provider]}
              </a>
            ))}
          </div>
          {error && <Feedback alert>{copy[error]}</Feedback>}
          <p className="text-body text-gray">{copy.optionalConnection}</p>
        </div>
        <Month />
      </div>
    </SectionShell>
  );
}
