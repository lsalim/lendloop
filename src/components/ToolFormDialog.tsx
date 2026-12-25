"use client";

import { useMutation } from "convex/react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITIONS,
  CONDITION_LABELS,
  DESCRIPTION_MAX,
  NAME_MAX,
  type Category,
  type Condition,
} from "../../convex/lib/tools";
import { errorMessage } from "@/lib/errors";

export type ToolDraft = {
  _id?: Id<"tools">;
  name: string;
  description: string;
  category: Category;
  condition: Condition;
};

export const EMPTY_TOOL: ToolDraft = {
  name: "",
  description: "",
  category: "power_tools",
  condition: "good",
};

const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const fieldClass =
  "min-h-11 rounded-lg border border-border bg-white px-3 font-[inherit] text-base font-normal";

/** "List a tool" when the draft has no id, "Edit tool" when it has one. */
export function ToolFormDialog({ tool, onClose }: { tool: ToolDraft; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [draft, setDraft] = useState(tool);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = tool._id !== undefined;

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const fields = {
      name: draft.name,
      description: draft.description,
      category: draft.category,
      condition: draft.condition,
    };
    try {
      if (tool._id) await update({ toolId: tool._id, ...fields });
      else await create(fields);
      ref.current?.close();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="tool-form-title"
      className="m-auto w-[calc(100%-48px)] max-w-[440px] rounded-xl p-6 text-ink backdrop:bg-[rgba(23,33,30,0.5)]"
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 id="tool-form-title" className="font-display text-[22px] font-semibold">
          {editing ? "Edit tool" : "List a tool"}
        </h2>
        <label className={labelClass}>
          Name
          <input
            type="text"
            required
            maxLength={NAME_MAX}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className={fieldClass}
          />
        </label>
        <div className="flex flex-wrap gap-3">
          <label className={`${labelClass} flex-[1_1_150px]`}>
            Category
            <select
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value as Category })}
              className={fieldClass}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className={`${labelClass} flex-[1_1_150px]`}>
            Condition
            <select
              value={draft.condition}
              onChange={(e) => setDraft({ ...draft, condition: e.target.value as Condition })}
              className={fieldClass}
            >
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={labelClass}>
          Description
          <textarea
            rows={3}
            maxLength={DESCRIPTION_MAX}
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            className={`${fieldClass} resize-y py-2.5`}
          />
        </label>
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
            disabled={saving}
            className="min-h-11 rounded-lg bg-brand px-5 font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
