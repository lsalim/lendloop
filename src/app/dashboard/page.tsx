"use client";

import { SignInButton } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { ReactNode, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "../../../convex/lib/tools";
import { EMPTY_TOOL, ToolFormDialog, type ToolDraft } from "@/components/ToolFormDialog";
import { formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { useToday } from "@/lib/useToday";

const TABS = [
  { id: "listings", label: "My listings" },
  { id: "requests", label: "My requests" },
  { id: "incoming", label: "Incoming requests" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const STATUS_COLORS: Record<string, string> = {
  Available: "text-brand",
  Approved: "text-brand",
  Pending: "text-warn",
  "On loan": "text-warn",
  Overdue: "text-danger",
};

const buttonPlain =
  "min-h-11 rounded-lg border border-border bg-white px-4 text-[15px] font-medium whitespace-nowrap text-ink disabled:opacity-60";
const buttonMain =
  "min-h-11 rounded-lg border border-brand bg-brand px-4 text-[15px] font-medium whitespace-nowrap text-white hover:bg-brand-dark disabled:opacity-60";

/** Runs one row action at a time and keeps Convex's refusal message. */
type Run = (key: string, action: () => Promise<unknown>) => void;

export default function DashboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-6 pt-10 pb-16">
      <AuthLoading>
        <p className="text-muted">Loading…</p>
      </AuthLoading>
      <Unauthenticated>
        <h1 className="font-display text-[32px] leading-tight font-bold">Dashboard</h1>
        <div className="flex flex-col items-start gap-4">
          <p className="text-muted">Sign in to see your listings and requests.</p>
          <SignInButton mode="modal">
            <button type="button" className={buttonMain}>
              Sign in
            </button>
          </SignInButton>
        </div>
      </Unauthenticated>
      <Authenticated>
        <Dashboard />
      </Authenticated>
    </main>
  );
}

function Dashboard() {
  const [tab, setTab] = useState<Tab>("listings");
  const [editing, setEditing] = useState<ToolDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run: Run = async (key, action) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-[32px] leading-tight font-bold">Dashboard</h1>
        <button type="button" onClick={() => setEditing(EMPTY_TOOL)} className={`${buttonMain} px-5 text-base font-semibold`}>
          List a tool
        </button>
      </div>

      <div role="tablist" aria-label="Dashboard" className="flex flex-wrap gap-6 border-b border-line">
        {TABS.map((t) => {
          const on = t.id === tab;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={on}
              aria-controls="dashboard-panel"
              onClick={() => {
                setTab(t.id);
                setError(null);
              }}
              className={`-mb-px min-h-12 border-b-[3px] font-semibold ${
                on ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-danger">
          {error}
        </p>
      )}

      <div role="tabpanel" id="dashboard-panel" aria-labelledby={`tab-${tab}`}>
        {tab === "listings" && <Listings onEdit={setEditing} run={run} busy={busy} />}
        {tab === "requests" && <MyRequests />}
        {tab === "incoming" && <Incoming run={run} busy={busy} />}
      </div>

      {editing && <ToolFormDialog tool={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function Listings({
  onEdit,
  run,
  busy,
}: {
  onEdit: (tool: ToolDraft) => void;
  run: Run;
  busy: string | null;
}) {
  const today = useToday();
  const tools = useQuery(api.tools.mine, today ? { today } : "skip");
  const remove = useMutation(api.tools.remove);

  if (tools === undefined) return <Loading />;
  if (tools.length === 0) return <Empty>You haven’t listed any tools yet.</Empty>;
  return (
    <ul>
      {tools.map((tool) => (
        <Row
          key={tool._id}
          title={tool.name}
          info={`${CATEGORY_LABELS[tool.category]} · ${CONDITION_LABELS[tool.condition]}`}
          status={tool.available ? "Available" : "On loan"}
        >
          <button type="button" className={buttonPlain} onClick={() => onEdit(tool)}>
            Edit
          </button>
          <button
            type="button"
            className={buttonPlain}
            disabled={busy === tool._id}
            onClick={() => {
              if (window.confirm(`Delete “${tool.name}”? This can’t be undone.`)) {
                run(tool._id, () => remove({ toolId: tool._id }));
              }
            }}
          >
            Delete
          </button>
        </Row>
      ))}
    </ul>
  );
}

function MyRequests() {
  const today = useToday();
  const loans = useQuery(api.loans.myRequests);

  if (loans === undefined) return <Loading />;
  if (loans.length === 0) {
    return (
      <Empty>
        You haven’t requested anything yet.{" "}
        <Link href="/tools" className="text-brand underline">
          Browse tools
        </Link>
      </Empty>
    );
  }
  return (
    <ul>
      {loans.map((loan) => (
        <Row
          key={loan._id}
          title={loan.toolName}
          info={`From ${loan.otherFirstName} · ${formatDay(loan.startDate)} to ${formatDay(loan.endDate)}`}
          status={loanStatus(loan, today)}
        />
      ))}
    </ul>
  );
}

function Incoming({ run, busy }: { run: Run; busy: string | null }) {
  const today = useToday();
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);

  if (loans === undefined) return <Loading />;
  if (loans.length === 0) return <Empty>No one has asked for your tools yet.</Empty>;
  return (
    <ul>
      {loans.map((loan) => {
        const pending = busy === loan._id;
        return (
          <Row
            key={loan._id}
            title={loan.toolName}
            info={`${loan.otherFirstName} · ${formatDay(loan.startDate)} to ${formatDay(loan.endDate)}`}
            status={loanStatus(loan, today)}
          >
            {loan.status === "pending" && (
              <>
                <button
                  type="button"
                  className={buttonPlain}
                  disabled={pending}
                  onClick={() => run(loan._id, () => decline({ loanId: loan._id }))}
                >
                  Decline
                </button>
                <button
                  type="button"
                  className={buttonMain}
                  disabled={pending}
                  onClick={() => run(loan._id, () => approve({ loanId: loan._id }))}
                >
                  Approve
                </button>
              </>
            )}
            {loan.status === "approved" && (
              <button
                type="button"
                className={buttonPlain}
                disabled={pending}
                onClick={() => run(loan._id, () => markReturned({ loanId: loan._id }))}
              >
                Mark returned
              </button>
            )}
          </Row>
        );
      })}
    </ul>
  );
}

/** "Overdue" is an approved loan past its end date; Convex stores it as approved. */
function loanStatus(loan: { status: string; endDate: string }, today: string | null): string {
  if (loan.status === "approved" && today !== null && loan.endDate < today) return "Overdue";
  return loan.status.charAt(0).toUpperCase() + loan.status.slice(1);
}

function Row({
  title,
  info,
  status,
  children,
}: {
  title: string;
  info: string;
  status: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line py-[18px]">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="font-semibold">{title}</div>
        <div className="text-[15px] text-muted">{info}</div>
      </div>
      <span className={`flex-[0_0_110px] text-[15px] font-medium ${STATUS_COLORS[status] ?? "text-muted"}`}>
        {status}
      </span>
      <div className="flex flex-[0_0_212px] justify-end gap-2">{children}</div>
    </li>
  );
}

function Loading() {
  return <p className="py-[18px] text-muted">Loading…</p>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-[18px] text-muted">{children}</p>;
}
