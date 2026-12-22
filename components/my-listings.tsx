"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ListToolButton } from "./tool-board";
import { ToolForm, type Tool } from "./tool-form";
import { ToolRow } from "./tool-row";
import { DialogButton, Empty, ErrorNote, Loading, PageTitle } from "./ui";
import { useSubmit } from "./use-submit";

export function MyListings() {
  const tools = useQuery(api.tools.mine);
  return (
    <>
      <PageTitle action={<ListToolButton />}>My listings</PageTitle>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You haven’t listed anything yet.</Empty>
      ) : (
        <ul className="rows">
          {tools.map((tool) => (
            <ToolRow key={tool._id} tool={tool}>
              <OwnerActions tool={tool} />
            </ToolRow>
          ))}
        </ul>
      )}
    </>
  );
}

function OwnerActions({ tool }: { tool: Tool }) {
  const remove = useMutation(api.tools.remove);
  const { pending, error, submit } = useSubmit();

  function onDelete() {
    if (confirm(`Delete “${tool.name}”? Open requests for it will be declined.`)) {
      void submit(() => remove({ toolId: tool._id }));
    }
  }

  return (
    <>
      <DialogButton label="Edit" title="Edit listing">
        {(close) => <ToolForm tool={tool} onDone={close} />}
      </DialogButton>
      <button type="button" className="btn" disabled={pending} onClick={onDelete}>
        Delete
      </button>
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}
