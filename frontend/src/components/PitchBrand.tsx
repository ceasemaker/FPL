import "./PitchBrand.css";

// Our name and address on the pitch, like the boards behind a goal, so a
// screenshot of any squad or lineup carries where it came from.
// "boards" puts one board in each top corner of the pitch. "strip" is a single
// tag that sits under the pitch instead, for the match page, where players
// stand all over the pitch and a board would cover someone.

const Mark = () => (
  <svg className="pb-mark" viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="15" fill="#101011" />
    <path d="M14 50 32 13l18 37" fill="none" stroke="#a5ff01" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="32" cy="38" r="6.5" fill="#fff" />
  </svg>
);

export function PitchBrand({ variant = "boards" }: { variant?: "boards" | "strip" }) {
  if (variant === "strip") {
    return (
      <div className="pb pb-strip" aria-hidden="true">
        <span className="pb-board"><Mark />AeroFPL <span className="pb-url">aerofpl.net</span></span>
      </div>
    );
  }
  return (
    <div className="pb" aria-hidden="true">
      <span className="pb-board"><Mark />AeroFPL</span>
      <span className="pb-board pb-url">aerofpl.net</span>
    </div>
  );
}
