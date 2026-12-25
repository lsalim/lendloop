"use client";

import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "../../convex/_generated/api";
import { useStoreUser } from "@/lib/useStoreUser";

const NAV = [
  { href: "/tools", label: "Tools" },
  { href: "/dashboard", label: "Dashboard" },
];

export function SiteHeader() {
  useStoreUser();
  const pathname = usePathname();
  // null when signed out. Only decides whether to show the link: Convex checks
  // the role again in every admin function.
  const me = useQuery(api.users.me);
  const nav = me?.role === "admin" ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;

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
            <nav aria-label="Main" className="flex flex-wrap items-center gap-7">
              {nav.map(({ href, label }) => {
                const current = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={current ? "page" : undefined}
                    className={`inline-flex min-h-11 items-center ${
                      current ? "font-semibold text-brand underline" : "text-ink hover:text-brand"
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
              <UserButton />
            </nav>
          </Show>
        </div>
      </div>
    </header>
  );
}
