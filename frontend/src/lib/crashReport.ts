import { track } from "@amplitude/unified";
import { crashProperties } from "./crashSafety";

// One named event per crash the visitor actually sees. Reporting must never
// make things worse, so anything it throws is swallowed.
export function reportCrash(error: unknown, pathname: string): void {
  try {
    track("App Crashed", crashProperties(error, pathname));
  } catch {
    /* analytics unavailable: the error screen still shows */
  }
}
