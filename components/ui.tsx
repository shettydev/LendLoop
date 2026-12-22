"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";

export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{children}</h1>
      {action}
    </div>
  );
}

export function Loading() {
  return (
    <p role="status" className="py-10 text-muted">
      Loading…
    </p>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-muted">{children}</p>;
}

export function ErrorNote({ children }: { children?: React.ReactNode }) {
  return children ? (
    <p role="alert" className="mt-2 text-sm font-medium text-late">
      {children}
    </p>
  ) : null;
}

// A button that opens a native dialog. The content mounts on open, so forms always start fresh. The
// dialog itself stays mounted: the browser returns focus to the button only when it closes in place.
export function DialogButton({
  label,
  title,
  className = "btn",
  children,
}: {
  label: string;
  title: string;
  className?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, [open]);

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg bg-surface p-6 text-ink"
      >
        {open && (
          <>
            <h2 id={titleId} className="mb-4 text-lg font-semibold">
              {title}
            </h2>
            {children(() => setOpen(false))}
          </>
        )}
      </dialog>
    </>
  );
}

export function FormButtons({ submitLabel, pending, onCancel }: { submitLabel: string; pending: boolean; onCancel: () => void }) {
  return (
    <div className="mt-6 flex justify-end gap-2">
      <button type="button" className="btn" onClick={onCancel}>
        Cancel
      </button>
      <button className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </div>
  );
}
