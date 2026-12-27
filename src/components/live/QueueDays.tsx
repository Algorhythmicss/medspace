"use client";
import {
  calendarDate,
  dayStateLabel,
  type DayInfo,
  type MemberDay,
} from "@/lib/queue-model";

export function QueueDays({
  days,
  index,
  choose,
}: {
  days: DayInfo[];
  index: number;
  choose: (i: number) => void;
}) {
  return (
    <div
      className="grid grid-cols-2 gap-2"
      role="group"
      aria-label="Clinic days in India"
    >
      {days.map((day, i) => {
        const mine = (day as MemberDay).mine;
        return (
          <button
            type="button"
            key={day.dayKey}
            aria-pressed={index === i}
            onClick={() => choose(i)}
            className={`rounded-2xl border px-3 py-3 text-left transition-colors ${index === i ? "border-peri bg-perisoft text-[var(--peri-2)]" : "border-hairline bg-surface text-ink2"}`}
          >
            <span className="flex flex-wrap items-center justify-between gap-x-1">
              <strong className="text-[15px]">
                {i ? "Tomorrow" : "Today"}
              </strong>
              {mine && mine.status !== "cancelled" && (
                <span className="rounded-full bg-peri px-2 py-0.5 text-xs font-semibold text-white">
                  #{mine.number}
                </span>
              )}
            </span>
            <span className="t-cap mt-0.5 block">
              {calendarDate(day.dayKey).split(", ").at(-1)}
            </span>
            <span className="t-micro mt-2 block font-medium">
              {day.state === "closed" && day.waiting > 0 && !i
                ? "Booking closed"
                : day.state === "later"
                  ? "Can book"
                  : dayStateLabel[day.state]}{" "}
              · {i ? day.booked : day.waiting} {i ? "booked" : "waiting"}
            </span>
          </button>
        );
      })}
    </div>
  );
}
