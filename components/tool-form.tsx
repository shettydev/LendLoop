"use client";

import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, CONDITIONS } from "@/convex/options";
import { ErrorNote, FormButtons } from "./ui";
import { useSubmit } from "./use-submit";

export type Tool = FunctionReturnType<typeof api.tools.list>[number];

export function ToolForm({ tool, onDone }: { tool?: Tool; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { pending, error, submit } = useSubmit();

  async function onSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // Convex validates every field, so the form only has to pass them on.
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as FunctionArgs<typeof api.tools.create>;
    if (await submit(() => (tool ? update({ toolId: tool._id, ...fields }) : create(fields)))) onDone();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="label">
        Name
        <input name="name" required maxLength={60} defaultValue={tool?.name} className="field" />
      </label>
      <div className="grid grid-cols-2 gap-4">
        <label className="label">
          Category
          <select name="category" defaultValue={tool?.category} className="field">
            {CATEGORIES.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Condition
          <select name="condition" defaultValue={tool?.condition} className="field">
            {CONDITIONS.map((condition) => (
              <option key={condition}>{condition}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="label">
        Short description
        <textarea name="description" required maxLength={300} rows={3} defaultValue={tool?.description} className="field" />
      </label>
      <ErrorNote>{error}</ErrorNote>
      <FormButtons submitLabel={tool ? "Save changes" : "List tool"} pending={pending} onCancel={onDone} />
    </form>
  );
}
