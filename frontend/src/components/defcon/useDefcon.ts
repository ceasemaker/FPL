import { useEffect, useState } from "react";
import type { DefconPayload } from "./defconModel";

// FPL's defensive-contribution record for every outfield player (/api/defcon/).
export function useDefcon(): { data: DefconPayload | null; error: string | null } {
  const [data, setData] = useState<DefconPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/defcon/").then((r) => (r.ok ? r.json() : Promise.reject())).then(setData)
      .catch(() => setError("DEFCON couldn't be loaded. Try again in a minute."));
  }, []);
  return { data, error };
}
