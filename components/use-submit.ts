import { useState } from "react";
import { errorText } from "@/lib/format";

// Runs a mutation and keeps its pending and error state. Resolves to true on success.
export function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(work: () => Promise<unknown>) {
    setPending(true);
    setError(undefined);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(errorText(cause));
      return false;
    } finally {
      setPending(false);
    }
  }
  return { pending, error, submit };
}
