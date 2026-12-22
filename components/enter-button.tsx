"use client";

import { SignInButton } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";
import Link from "next/link";

export function EnterButton() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (isAuthenticated) {
    return (
      <Link href="/tools" className="btn btn-primary">
        Open the tool board
      </Link>
    );
  }
  return (
    <SignInButton mode="modal" forceRedirectUrl="/tools">
      <button className="btn btn-primary" disabled={isLoading}>
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
}
