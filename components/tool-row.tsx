import { availability } from "@/lib/format";
import type { Tool } from "./tool-form";

export function ToolRow({ tool, children }: { tool: Tool; children?: React.ReactNode }) {
  const { available, label } = availability(tool.booked);
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="font-semibold break-words">{tool.name}</h2>
        <p className="mt-1 text-sm break-words">{tool.description}</p>
        <p className="mt-2 text-sm text-muted">
          {tool.category} · {tool.condition} · {tool.isMine ? "yours" : tool.ownerName}
          {tool.ownerTrusted && <span className="font-medium text-brand"> · ✓ Trusted Lender</span>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`text-sm font-medium ${available ? "text-brand" : "text-late"}`}>{label}</span>
        {children}
      </div>
    </li>
  );
}
