import { fetchQuery } from "convex/nextjs";
import { connection } from "next/server";
import { Suspense } from "react";
import { EnterButton } from "@/components/enter-button";
import { api } from "@/convex/_generated/api";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 sm:py-24">
      <p className="text-lg font-semibold text-brand">LendLoop</p>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        Borrow what you need. Lend what you don’t.
      </h1>
      <p className="mt-4 max-w-xl text-lg text-muted">
        A shared shelf for the neighborhood: ask for a tool, pick your dates, bring it back.
      </p>
      <div className="mt-8">
        <EnterButton />
      </div>

      <h2 className="mt-16 text-xl font-semibold">Available now</h2>
      <Suspense fallback={<p className="mt-4 text-muted">Loading tools…</p>}>
        <AvailableTools />
      </Suspense>
    </main>
  );
}

async function AvailableTools() {
  await connection(); // Always read the current list, never one saved at build time.
  const tools = await fetchQuery(api.tools.listPublic, {});
  if (tools.length === 0) {
    return <p className="mt-4 text-muted">Nothing on the shelf right now. Sign in to list the first tool.</p>;
  }
  return (
    <ul className="rows mt-4">
      {tools.map((tool, index) => (
        <li key={index} className="flex items-baseline justify-between gap-4 px-4 py-3">
          <span className="font-medium">{tool.name}</span>
          <span className="shrink-0 text-sm text-muted capitalize">{tool.category}</span>
        </li>
      ))}
    </ul>
  );
}
