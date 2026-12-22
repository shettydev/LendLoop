"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { timeAgo } from "@/lib/format";
import { DELIVERY, LoanList, NOTIFICATION } from "./loan-list";
import type { Tool } from "./tool-form";
import { ToolRow } from "./tool-row";
import { Empty, ErrorNote, Loading, PageTitle } from "./ui";
import { useSubmit } from "./use-submit";

export function AdminPanel() {
  const me = useQuery(api.users.me);
  if (!me) return <Loading />;
  if (me.role !== "admin") return <Empty>This page is for admins.</Empty>;
  return (
    <>
      <PageTitle>Admin</PageTitle>
      <Section title="Automation problems">
        <Problems />
      </Section>
      <Section title="All loans">
        <AllLoans />
      </Section>
      <Section title="All listings">
        <AllListings />
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mb-10">
      <h2 className="mb-3 font-semibold text-muted">{title}</h2>
      {children}
    </section>
  );
}

function Problems() {
  const problems = useQuery(api.notifications.problems);
  if (!problems) return <Loading />;
  if (problems.length === 0) return <Empty>Every notification was delivered.</Empty>;
  return (
    <ul className="rows">
      {problems.map((problem) => (
        <li key={problem._id} className="px-4 py-3 text-sm">
          <p className="font-medium">
            {problem.toolName}: {NOTIFICATION[problem.kind].toLowerCase()}{" "}
            <span className="text-late">{DELIVERY[problem.status]}</span>
          </p>
          <p className="text-muted">
            {problem.error} · {timeAgo(problem.updatedAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}

function AllLoans() {
  return <LoanList loans={useQuery(api.loans.all)} viewer="admin" empty="No loans yet." />;
}

function AllListings() {
  const tools = useQuery(api.tools.list, {});
  if (!tools) return <Loading />;
  if (tools.length === 0) return <Empty>No listings yet.</Empty>;
  return (
    <ul className="rows">
      {tools.map((tool) => (
        <ToolRow key={tool._id} tool={tool}>
          <Moderation tool={tool} />
        </ToolRow>
      ))}
    </ul>
  );
}

function Moderation({ tool }: { tool: Tool }) {
  const setTrusted = useMutation(api.users.setTrusted);
  const adminRemove = useMutation(api.tools.adminRemove);
  const { pending, error, submit } = useSubmit();

  function onRemove() {
    if (confirm(`Remove “${tool.name}” by ${tool.ownerName}? Open requests for it will be declined.`)) {
      void submit(() => adminRemove({ toolId: tool._id }));
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => submit(() => setTrusted({ userId: tool.ownerId, trusted: !tool.ownerTrusted }))}
      >
        {tool.ownerTrusted ? `Untrust ${tool.ownerName}` : `Trust ${tool.ownerName}`}
      </button>
      <button type="button" className="btn" disabled={pending} onClick={onRemove}>
        Remove
      </button>
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}
