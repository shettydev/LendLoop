"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/convex/_generated/api";
import { ErrorNote, Loading } from "./ui";
import { useSubmit } from "./use-submit";

const LINKS = [
  { href: "/tools", label: "Tools" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming requests" },
];

// Hides pages from signed-out visitors. This is only for a tidy UI: Convex enforces access.
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthLoading>
        <div className="mx-auto max-w-4xl px-4">
          <Loading />
        </div>
      </AuthLoading>
      <Unauthenticated>
        <main className="mx-auto max-w-md px-4 py-24 text-center">
          <h1 className="text-2xl font-semibold">Sign in to continue</h1>
          <p className="mt-2 mb-6 text-muted">This page is for signed-in neighbors.</p>
          <SignInButton mode="modal">
            <button className="btn btn-primary">Sign in</button>
          </SignInButton>
        </main>
      </Unauthenticated>
      <Authenticated>
        <SignedIn>{children}</SignedIn>
      </Authenticated>
    </>
  );
}

function SignedIn({ children }: { children: React.ReactNode }) {
  const me = useQuery(api.users.me);
  const store = useMutation(api.users.store);
  const { error, submit } = useSubmit();
  const pathname = usePathname();

  // Creates the Convex user on first sign-in and picks up name or email changes later.
  useEffect(() => {
    void submit(() => store());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sign-in
  }, []);

  const links = me?.role === "admin" ? [...LINKS, { href: "/admin", label: "Admin" }] : LINKS;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-16">
      <header className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-4">
        <Link href="/" className="font-semibold text-brand">
          LendLoop
        </Link>
        <nav aria-label="Main" className="order-last flex w-full gap-x-5 overflow-x-auto sm:order-none sm:w-auto sm:flex-1">
          {links.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className="py-2 text-sm whitespace-nowrap text-muted hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto">
          <UserButton />
        </div>
      </header>
      <main>{me ? children : error ? <ErrorNote>{error}</ErrorNote> : <Loading />}</main>
    </div>
  );
}
