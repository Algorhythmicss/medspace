"use client";
import { useEffect, useState } from "react";

type Arrival = {
  id: string;
  revision: number;
  status: string;
  number: number | null;
};

// Prefetching a link or reading a historical file cannot start a timer.
// A focused visit, or opening a file after calling this patient, can.
export default function ConsultationStart({ entry }: { entry: Arrival }) {
  const running = entry.status === "in_consultation";
  const [message, setMessage] = useState(
    running ? "Consultation started" : "Confirming consultation…",
  );
  useEffect(() => {
    if (running) return;
    let disposed = false,
      requested = false;
    async function begin() {
      if (document.hidden || requested || disposed) return;
      requested = true;
      try {
        const response = await fetch("/api/live?view=doctor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "start",
            entryId: entry.id,
            revision: entry.revision,
            commandId: crypto.randomUUID(),
          }),
          signal: AbortSignal.timeout(12000),
        });
        const data = await response.json();
        if (!disposed)
          setMessage(response.ok ? "Consultation started" : data.message);
      } catch {
        if (!disposed)
          setMessage(
            "Couldn’t confirm timing. Check the live queue before switching.",
          );
      }
    }
    const timer = setTimeout(begin, 180);
    document.addEventListener("visibilitychange", begin);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", begin);
    };
  }, [entry.id, entry.revision, running]);
  return (
    <p
      role="status"
      className="t-cap mb-3 rounded-xl bg-perisoft px-3 py-2 text-[var(--peri-2)]"
    >
      {entry.number ? "#" + entry.number + " · " : ""}
      {message}
    </p>
  );
}
