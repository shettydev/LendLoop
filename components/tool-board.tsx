"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { CATEGORIES } from "@/convex/options";
import { BorrowForm } from "./borrow-form";
import { ToolForm } from "./tool-form";
import { ToolRow } from "./tool-row";
import { DialogButton, Empty, Loading, PageTitle } from "./ui";

export function ListToolButton() {
  return (
    <DialogButton label="List a tool" title="List a tool" className="btn btn-primary">
      {(close) => <ToolForm onDone={close} />}
    </DialogButton>
  );
}

export function ToolBoard() {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>();
  const tools = useQuery(api.tools.list, { category });

  return (
    <>
      <PageTitle action={<ListToolButton />}>Tools</PageTitle>
      <div role="group" aria-label="Filter by category" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...CATEGORIES].map((option) => (
          <button
            key={option ?? "all"}
            type="button"
            aria-pressed={category === option}
            onClick={() => setCategory(option)}
            className="btn capitalize aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
          >
            {option ?? "All"}
          </button>
        ))}
      </div>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>{category ? `No ${category} tools listed yet.` : "No tools listed yet. Be the first."}</Empty>
      ) : (
        <ul className="rows">
          {tools.map((tool) => (
            <ToolRow key={tool._id} tool={tool}>
              {!tool.isMine && (
                <DialogButton label="Request" title={`Borrow: ${tool.name}`}>
                  {(close) => <BorrowForm tool={tool} onDone={close} />}
                </DialogButton>
              )}
            </ToolRow>
          ))}
        </ul>
      )}
    </>
  );
}
