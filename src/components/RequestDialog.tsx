"use client";

import { useMutation } from "convex/react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { addDays, todayLocal } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";

const inputClass =
  "min-h-11 rounded-lg border border-border px-3 font-[inherit] text-base font-normal";

export function RequestDialog({
  toolId,
  toolName,
  onClose,
}: {
  toolId: Id<"tools">;
  toolName: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const request = useMutation(api.loans.request);
  const [today] = useState(todayLocal);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => addDays(today, 2));
  const [state, setState] = useState<"editing" | "sending" | "sent">("editing");
  const [error, setError] = useState<string | null>(null);

  // A native modal dialog: focus moves in, Escape closes, the page behind is inert.
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      await request({ toolId, startDate, endDate });
      setState("sent");
    } catch (e) {
      setError(errorMessage(e));
      setState("editing");
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="request-title"
      className="m-auto w-[calc(100%-48px)] max-w-[420px] rounded-xl p-6 text-ink backdrop:bg-[rgba(23,33,30,0.5)]"
    >
      <div className="flex flex-col gap-5">
        <h2 id="request-title" className="font-display text-[22px] font-semibold">
          Request: {toolName}
        </h2>

        {state === "sent" ? (
          <>
            <p>Request sent. The owner will approve or decline it.</p>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="min-h-11 rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark"
            >
              Done
            </button>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-5">
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-[1_1_150px] flex-col gap-1.5 text-sm font-medium">
                From
                <input
                  type="date"
                  required
                  min={today}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="flex flex-[1_1_150px] flex-col gap-1.5 text-sm font-medium">
                To
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={inputClass}
                />
              </label>
            </div>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => ref.current?.close()}
                className="min-h-11 rounded-lg border border-border bg-white px-4 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={state === "sending"}
                className="min-h-11 rounded-lg bg-brand px-5 font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
              >
                {state === "sending" ? "Sending…" : "Send request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
