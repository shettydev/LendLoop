"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { today } from "@/convex/dates";
import { formatRange, timeAgo } from "@/lib/format";
import { Empty, ErrorNote, Loading, PageTitle } from "./ui";
import { useSubmit } from "./use-submit";

type Loan = FunctionReturnType<typeof api.loans.mine>[number];
type Action = FunctionArgs<typeof api.loans.act>["action"];
type Viewer = "borrower" | "lender" | "admin";

const STATUS = {
  requested: "Waiting for an answer",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};

// Which buttons each viewer sees. Convex checks the same rules.
const ACTIONS: Record<Viewer, Partial<Record<Loan["status"], { action: Action; label: string }[]>>> = {
  borrower: { requested: [{ action: "cancel", label: "Cancel request" }] },
  lender: {
    requested: [
      { action: "approve", label: "Approve" },
      { action: "decline", label: "Decline" },
    ],
    approved: [{ action: "return", label: "Mark as returned" }],
  },
  admin: {},
};

export const NOTIFICATION = {
  requested: "Request email",
  approved: "Approval email",
  declined: "Decline email",
  cancelled: "Cancellation email",
  returned: "Return email",
  overdue: "Reminder",
};
export const DELIVERY = {
  pending: "queued",
  sent: "sent",
  failed: "could not be sent",
  unconfirmed: "not confirmed",
  skipped: "no longer needed",
};

export function MyRequests() {
  const loans = useQuery(api.loans.mine);
  return (
    <>
      <PageTitle>My requests</PageTitle>
      <LoanList loans={loans} viewer="borrower" empty="You haven’t asked to borrow anything yet." />
    </>
  );
}

export function IncomingRequests() {
  const loans = useQuery(api.loans.incoming);
  return (
    <>
      <PageTitle>Incoming requests</PageTitle>
      <LoanList loans={loans} viewer="lender" empty="Nobody has asked for your tools yet." />
    </>
  );
}

export function LoanList({ loans, viewer, empty }: { loans?: Loan[]; viewer: Viewer; empty: string }) {
  // Re-render every minute so "sent 2 minutes ago" and "Overdue" stay true on an open page.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (!loans) return <Loading />;
  if (loans.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="rows">
      {loans.map((loan) => (
        <LoanRow key={loan._id} loan={loan} viewer={viewer} />
      ))}
    </ul>
  );
}

function LoanRow({ loan, viewer }: { loan: Loan; viewer: Viewer }) {
  const act = useMutation(api.loans.act);
  const { pending, error, submit } = useSubmit();
  const overdue = loan.status === "approved" && loan.endDate < today();
  const people = {
    borrower: `from ${loan.lenderName}`,
    lender: `for ${loan.borrowerName}`,
    admin: `${loan.lenderName} → ${loan.borrowerName}`,
  };

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="font-semibold break-words">{loan.toolName}</h2>
        <p className="mt-1 text-sm text-muted">
          {formatRange(loan.startDate, loan.endDate)} · {people[viewer]}
        </p>
        {loan.activity.length > 0 && (
          <ul aria-label="Recent activity" className="mt-2 text-sm text-muted">
            {loan.activity.map((item) => (
              <li key={item._id}>
                {NOTIFICATION[item.kind]} {DELIVERY[item.status]} {timeAgo(item.updatedAt)}
              </li>
            ))}
          </ul>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`text-sm font-medium ${overdue ? "text-late" : ""}`}>
          {overdue ? "Overdue" : STATUS[loan.status]}
        </span>
        {ACTIONS[viewer][loan.status]?.map(({ action, label }) => (
          <button
            key={action}
            type="button"
            disabled={pending}
            onClick={() => submit(() => act({ loanId: loan._id, action }))}
            className={action === "approve" ? "btn btn-primary" : "btn"}
          >
            {label}
          </button>
        ))}
      </div>
    </li>
  );
}
