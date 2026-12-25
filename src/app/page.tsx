"use client";

import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { CATEGORY_LABELS } from "../../convex/lib/tools";
import { useToday } from "@/lib/useToday";

const ctaClass =
  "inline-flex min-h-12 items-center rounded-lg bg-brand px-6 font-semibold text-white hover:bg-brand-dark";

export default function Home() {
  const today = useToday();
  // Public query: returns only { name, category } for tools available now.
  const tools = useQuery(api.tools.listPublic, today ? { today } : "skip");

  return (
    <main className="mx-auto flex w-full max-w-[1040px] flex-col gap-16 px-6 pt-[72px] pb-16">
      <section className="flex flex-col items-start gap-7">
        <h1 className="max-w-[720px] font-display text-[40px] leading-[1.08] font-bold tracking-[-0.02em] sm:text-[56px]">
          Borrow what you need. Lend what you don’t.
        </h1>
        <Show when="signed-out">
          <SignInButton mode="modal">
            <button type="button" className={ctaClass}>
              Sign in to lend or borrow
            </button>
          </SignInButton>
        </Show>
        <Show when="signed-in">
          <Link href="/tools" className={ctaClass}>
            Browse tools
          </Link>
        </Show>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="font-display text-[22px] font-semibold">Available now</h2>
        {tools === undefined ? (
          <p className="text-muted">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="text-muted">Nothing is available right now.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {tools.map((tool, i) => (
              <li
                key={`${i}-${tool.name}`}
                className="flex items-center justify-between gap-3 rounded-lg bg-surface p-4"
              >
                <span className="font-medium">{tool.name}</span>
                <span className="text-sm whitespace-nowrap text-muted">
                  {CATEGORY_LABELS[tool.category]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
