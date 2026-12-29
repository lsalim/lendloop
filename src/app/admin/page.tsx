"use client";

import { AuthLoading, Authenticated, Unauthenticated, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { CATEGORY_LABELS } from "../../../convex/lib/tools";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { useToday } from "@/lib/useToday";

const th = "border-b border-line py-3 pr-4 text-left text-sm font-medium text-muted";
const td = "border-b border-line py-3 pr-4 text-left";

const STATUS_COLORS: Record<string, string> = {
  Approved: "text-brand",
  Pending: "text-warn",
  Overdue: "text-danger",
};

export default function AdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1040px] flex-col gap-10 px-6 pt-10 pb-16">
      <h1 className="font-display text-[32px] leading-tight font-bold">Admin</h1>
      <AuthLoading>
        <p className="text-muted">Loading…</p>
      </AuthLoading>
      <Unauthenticated>
        <p className="text-muted">This page is for admins. Sign in first.</p>
      </Unauthenticated>
      <Authenticated>
        <AdminGate />
      </Authenticated>
    </main>
  );
}

/** Only renders the admin tables for admins. Convex checks again on every call. */
function AdminGate() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p className="text-muted">Loading…</p>;
  if (me === null || me.role !== "admin") {
    return <p className="text-muted">This page is for admins.</p>;
  }
  return <AdminTables />;
}

function AdminTables() {
  const today = useToday();
  const tools = useQuery(api.admin.listTools);
  const loans = useQuery(api.admin.listLoans);
  const removeTool = useMutation(api.admin.removeTool);
  const setTrusted = useMutation(api.admin.setTrusted);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-danger">
          {error}
        </p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl font-semibold">Listings</h2>
        {tools === undefined ? (
          <p className="text-muted">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="text-muted">No tools listed.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className={`${th} w-[26%]`}>Tool</th>
                  <th scope="col" className={`${th} w-[20%]`}>Category</th>
                  <th scope="col" className={`${th} w-[14%]`}>Owner</th>
                  <th scope="col" className={`${th} w-[26%]`}>Lender status</th>
                  <th scope="col" className={`${th} w-[14%]`}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tools.map((tool) => (
                  <tr key={tool._id}>
                    <th scope="row" className={`${td} font-semibold`}>{tool.name}</th>
                    <td className={td}>{CATEGORY_LABELS[tool.category]}</td>
                    <td className={td}>{tool.ownerFirstName}</td>
                    <td className={td}>
                      {/* Trust belongs to the owner: it changes every row of theirs. */}
                      <button
                        type="button"
                        aria-pressed={tool.ownerTrusted}
                        disabled={busy === `trust-${tool.ownerId}`}
                        onClick={() =>
                          run(`trust-${tool.ownerId}`, () =>
                            setTrusted({ userId: tool.ownerId, trusted: !tool.ownerTrusted }),
                          )
                        }
                        className={`min-h-11 rounded-lg border border-brand px-3.5 text-[15px] font-medium text-brand disabled:opacity-60 ${
                          tool.ownerTrusted ? "bg-brand-soft" : "bg-white"
                        }`}
                      >
                        {tool.ownerTrusted ? "Trusted Lender" : "Mark as trusted"}
                      </button>
                    </td>
                    <td className={td}>
                      <button
                        type="button"
                        disabled={busy === tool._id}
                        onClick={() => {
                          if (window.confirm(`Remove “${tool.name}” for everyone? This can’t be undone.`)) {
                            run(tool._id, () => removeTool({ toolId: tool._id }));
                          }
                        }}
                        className="min-h-11 rounded-lg border border-danger bg-white px-3.5 text-[15px] font-medium text-danger disabled:opacity-60"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl font-semibold">All loans</h2>
        {loans === undefined ? (
          <p className="text-muted">Loading…</p>
        ) : loans.length === 0 ? (
          <p className="text-muted">No loans yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className={`${th} w-[20%]`}>Tool</th>
                  <th scope="col" className={`${th} w-[13%]`}>Lender</th>
                  <th scope="col" className={`${th} w-[13%]`}>Borrower</th>
                  <th scope="col" className={`${th} w-[20%]`}>Dates</th>
                  <th scope="col" className={`${th} w-[11%]`}>Status</th>
                  <th scope="col" className={`${th} w-[23%]`}>Automation</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((loan) => {
                  const status =
                    loan.status === "approved" && today !== null && loan.endDate < today
                      ? "Overdue"
                      : loan.status.charAt(0).toUpperCase() + loan.status.slice(1);
                  return (
                    <tr key={loan._id}>
                      <th scope="row" className={`${td} font-semibold`}>{loan.toolName}</th>
                      <td className={td}>{loan.lenderFirstName}</td>
                      <td className={td}>{loan.borrowerFirstName}</td>
                      <td className={td}>
                        {formatDay(loan.startDate)} to {formatDay(loan.endDate)}
                      </td>
                      <td className={`${td} font-medium ${STATUS_COLORS[status] ?? "text-muted"}`}>
                        {status}
                      </td>
                      <td className={`${td} text-sm`}>
                        <AutomationIssues loan={loan} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

type AdminLoan = NonNullable<ReturnType<typeof useQuery<typeof api.admin.listLoans>>>[number];

/** Failed notifications and unconfirmed reminders: what an admin should follow up. */
function AutomationIssues({ loan }: { loan: AdminLoan }) {
  const failure = loan.notifyFailure;
  if (failure === null && loan.unconfirmedReminder === null) {
    return <span className="text-muted">OK</span>;
  }
  return (
    <div className="flex flex-col gap-1">
      {failure !== null && (
        <span className="font-medium text-danger" title={failure.error}>
          Notification failed: {failure.event.replace("loan.", "")}, {failure.attempts} tries
        </span>
      )}
      {loan.unconfirmedReminder !== null && (
        <span className="font-medium text-warn">
          Reminder for {formatDay(loan.unconfirmedReminder)} not confirmed sent
        </span>
      )}
    </div>
  );
}
