import { useState } from 'react';

/** One request at a time, keeping the reason for the form to show if the server refuses. */
export function useRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (request: () => Promise<string | null>) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    const problem = await request();
    setBusy(false);
    setError(problem);
  };
  return { busy, error, run };
}
