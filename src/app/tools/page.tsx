"use client";

import { SignInButton } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITION_LABELS,
  type Category,
} from "../../../convex/lib/tools";
import { RequestDialog } from "@/components/RequestDialog";
import { useToday } from "@/lib/useToday";

export default function ToolsPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-6 pt-10 pb-16">
      <h1 className="font-display text-[32px] leading-tight font-bold">Tools</h1>
      <AuthLoading>
        <p className="text-muted">Loading…</p>
      </AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-start gap-4">
          <p className="text-muted">Sign in to see the details and request a tool.</p>
          <SignInButton mode="modal">
            <button
              type="button"
              className="min-h-11 rounded-lg bg-brand px-5 font-semibold text-white hover:bg-brand-dark"
            >
              Sign in
            </button>
          </SignInButton>
        </div>
      </Unauthenticated>
      <Authenticated>
        <ToolList />
      </Authenticated>
    </main>
  );
}

const FILTERS: { value: Category | undefined; label: string }[] = [
  { value: undefined, label: "All" },
  ...CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
];

function ToolList() {
  const today = useToday();
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const [requesting, setRequesting] = useState<{ id: Id<"tools">; name: string } | null>(null);
  const tools = useQuery(api.tools.list, today ? { category, today } : "skip");

  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {FILTERS.map((f) => {
          const on = f.value === category;
          return (
            <button
              key={f.label}
              type="button"
              aria-pressed={on}
              onClick={() => setCategory(f.value)}
              className={`min-h-11 rounded-full border px-4 font-medium ${
                on ? "border-brand bg-brand text-white" : "border-[#b9c4c0] bg-white text-ink"
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {tools === undefined ? (
        <p className="text-muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="text-muted">
          {category ? "No tools in this category yet." : "No tools listed yet."}
        </p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {tools.map((tool) => (
            <li
              key={tool._id}
              className="flex flex-col gap-3 rounded-[10px] border border-line p-5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">{tool.name}</h2>
                <span
                  className={`text-sm font-medium whitespace-nowrap ${
                    tool.available ? "text-brand" : "text-warn"
                  }`}
                >
                  {tool.available ? "Available" : "On loan"}
                </span>
              </div>
              {tool.description && (
                <p className="text-[15px] text-muted">{tool.description}</p>
              )}
              <div className="text-sm text-muted">
                {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>{tool.isMine ? "You" : tool.ownerFirstName}</span>
                {tool.ownerTrusted && (
                  <span className="rounded bg-brand-soft px-2 py-0.5 font-medium text-brand">
                    Trusted Lender
                  </span>
                )}
              </div>
              {tool.isMine ? null : tool.available ? (
                <button
                  type="button"
                  onClick={() => setRequesting({ id: tool._id, name: tool.name })}
                  className="mt-auto min-h-11 rounded-lg bg-brand font-semibold text-white hover:bg-brand-dark"
                >
                  Request
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="mt-auto min-h-11 cursor-default rounded-lg bg-[#eceff0] font-semibold text-[#56635f]"
                >
                  On loan
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {requesting && (
        <RequestDialog
          toolId={requesting.id}
          toolName={requesting.name}
          onClose={() => setRequesting(null)}
        />
      )}
    </>
  );
}
