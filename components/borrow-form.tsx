"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { today } from "@/convex/dates";
import { formatRange } from "@/lib/format";
import type { Tool } from "./tool-form";
import { ErrorNote, FormButtons } from "./ui";
import { useSubmit } from "./use-submit";

export function BorrowForm({ tool, onDone }: { tool: Tool; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const { pending, error, submit } = useSubmit();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  async function onSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await submit(() => request({ toolId: tool._id, startDate, endDate }))) onDone();
  }

  return (
    <form onSubmit={onSubmit}>
      {tool.booked.length > 0 && (
        <p className="mb-4 text-sm text-muted">
          Already booked: {tool.booked.map((b) => formatRange(b.startDate, b.endDate)).join(", ")}
        </p>
      )}
      <div className="grid grid-cols-2 gap-4">
        <label className="label">
          From
          <input
            type="date"
            required
            min={today()}
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            className="field"
          />
        </label>
        <label className="label">
          Until
          <input
            type="date"
            required
            min={startDate || today()}
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
            className="field"
          />
        </label>
      </div>
      <p className="mt-4 text-sm text-muted">{tool.ownerName} will get an email and can approve or decline.</p>
      <ErrorNote>{error}</ErrorNote>
      <FormButtons submitLabel="Send request" pending={pending} onCancel={onDone} />
    </form>
  );
}
