"use client";

import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { useStoreUser } from "@/lib/useStoreUser";

export function SiteHeader() {
  useStoreUser();

  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-[1040px] flex-wrap items-center justify-between gap-4 px-6 py-3.5">
        <Link href="/" className="font-display text-[22px] font-bold text-brand">
          LendLoop
        </Link>
        {/* Sign-in buttons follow Clerk's session. Data access follows Convex
            (useConvexAuth / <Authenticated>), which also checks the token. */}
        <div className="flex min-h-11 items-center">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button
                type="button"
                className="inline-flex min-h-11 items-center px-4 font-medium text-brand hover:text-brand-dark"
              >
                Sign in
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <UserButton />
          </Show>
        </div>
      </div>
    </header>
  );
}
