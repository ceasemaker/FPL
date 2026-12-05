// Small pieces the Pink Matches area shares between its views.

// Change some URL parameters in place (null or "" removes one).
export function setParam(params: URLSearchParams, setParams: (p: URLSearchParams, o: { replace: boolean }) => void) {
  return (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v == null || v === "") next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  };
}

// The one drawn arrow, in the ink.
export function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={dir === "left" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" strokeLinejoin="miter" />
    </svg>
  );
}
