// Which edition of the paper this page load is printing.
//
// "The Pink" (Design.md) is built behind a preview switch. A small script in
// index.html decides before the first paint: `?edition=pink` turns it on and
// remembers it in this browser, `?edition=classic` turns it off. When it is
// on, <html data-edition="pink"> is set and every Pink style applies. The
// edition never changes without a full page load, so reading it once is safe.

export type Edition = "pink" | "classic";

export function currentEdition(): Edition {
  if (typeof document === "undefined") return "classic";
  return document.documentElement.dataset.edition === "pink" ? "pink" : "classic";
}

export const isPink = currentEdition() === "pink";

// A link to this same page in the other edition. It is a full page load (not
// a router link) so the switch in index.html runs again.
export function editionHref(edition: Edition, location: { pathname: string; search: string; hash: string }): string {
  const params = new URLSearchParams(location.search);
  params.set("edition", edition);
  return `${location.pathname}?${params.toString()}${location.hash}`;
}
