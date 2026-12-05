import { message, useContent } from "@/content";
import { possibleTimes } from "@/lib/time";
import { Input } from "./shared";

export interface LocalTime {
  local: string;
  offset: number | null;
}
export function LocalTimeInput({
  label,
  zone,
  value,
  onChange,
  required = false,
}: {
  label: string;
  zone: string;
  value: LocalTime;
  onChange: (v: LocalTime) => void;
  required?: boolean;
}) {
  const { copy, locale } = useContent();
  const times = possibleTimes(value.local, zone);
  return (
    <>
      <label>
        {label}
        <Input
          type="datetime-local"
          required={required}
          value={value.local}
          onChange={(e) => onChange({ local: e.target.value, offset: null })}
        />
      </label>
      {times.length > 1 && (
        <label>
          {message(copy.repeatedTime, { label })}
          <select
            className="field"
            required
            value={value.offset ?? ""}
            onChange={(e) =>
              onChange({ ...value, offset: e.target.value === "" ? null : Number(e.target.value) })
            }
          >
            <option value="">{copy.chooseOffset}</option>
            {times.map((time) => (
              <option key={time.offset} value={time.offset}>
                {time.setLocale(locale).toFormat("ZZZZ (ZZ)")}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}
