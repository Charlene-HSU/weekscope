import { createContext, useContext } from "react";
import { Info } from "luxon";
import { dateLabel, slotLabel } from "@/lib/time";
import type { Slot } from "@/lib/models";
import { en, type Copy } from "./en";
import { zhTW } from "./zh-TW";

export type Locale = "en-US" | "zh-TW";
export type MessageKey = keyof Copy;
export const providerNames = { google: "Google", github: "GitHub" };

export function message(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => String(values[key] ?? whole));
}

function content(locale: Locale, copy: Copy) {
  return {
    locale,
    copy,
    weekdays: Info.weekdays("long", { locale }),
    duration(minutes: number) {
      const hours = Math.floor(minutes / 60),
        remainder = minutes % 60;
      return message(
        !hours ? copy.durationMinutes : !remainder ? copy.durationHours : copy.durationMixed,
        {
          hours,
          minutes: remainder,
        },
      );
    },
    dateLabel: (value: string, zone: string, options?: Intl.DateTimeFormatOptions) =>
      dateLabel(value, zone, options, locale),
    slotLabel: (slot: Slot, zone: string) => slotLabel(slot, zone, locale),
  };
}

export const languages = {
  "en-US": content("en-US", en),
  "zh-TW": content("zh-TW", zhTW),
};

export const LocaleContext = createContext<Locale>("en-US");

export function useContent() {
  return languages[useContext(LocaleContext)];
}

export function preferredLocale(): Locale {
  try {
    const saved = localStorage.getItem("weekscope.language");
    if (saved === "zh-TW" || saved === "en-US") return saved;
  } catch {
    // Browsers can disable persistent storage.
  }
  for (const language of navigator.languages) {
    if (/^zh\b/i.test(language)) return "zh-TW";
    if (/^en\b/i.test(language)) return "en-US";
  }
  return "en-US";
}

const authErrors: Record<string, MessageKey> = {
  cancelled: "authCancelled",
  expired_flow: "authExpired",
  provider_unavailable: "unavailable",
  identity_mismatch: "authMismatch",
  identity_in_use: "authOwned",
  reauth_required: "reauthRequired",
  reauth_unavailable: "reauthUnavailable",
};

export function authErrorKey(code: string | null) {
  if (!code) return null;
  return Object.hasOwn(authErrors, code) ? authErrors[code] : "authUnknown";
}

const connectionMessages: Record<string, MessageKey> = {
  connected: "connectionSaved",
  cancelled: "connectionCancelled",
  in_use: "connectionInUse",
};

export function connectionKey(code: string) {
  return Object.hasOwn(connectionMessages, code) ? connectionMessages[code] : "connectionFailed";
}
