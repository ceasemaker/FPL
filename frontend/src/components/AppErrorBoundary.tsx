import { Component, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { reportCrash } from "../lib/crashReport";
import { claimAutoReload, isChunkLoadError } from "../lib/crashSafety";

// Catches a crash while drawing a page so the visitor gets a message and a way
// out instead of a blank screen. Around the routed pages it leaves the menu
// working; around the whole app it is the last resort.

interface Props { children: ReactNode; /** A change clears the error, e.g. moving to another page. */ resetKey?: string }
interface State { failed: boolean; chunk: boolean }

function sessionStore(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, chunk: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, chunk: isChunkLoadError(error) };
  }

  componentDidCatch(error: unknown) {
    // A page whose code file has gone (a new version was deployed) usually
    // works after one reload. Only one: a second failure shows the message.
    if (isChunkLoadError(error) && claimAutoReload(sessionStore(), Date.now())) {
      window.location.reload();
      return;
    }
    reportCrash(error, window.location.pathname);
  }

  componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false, chunk: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="aero-page" role="alert">
        <h1>{this.state.chunk ? "This page didn't finish loading" : "Something went wrong on this page"}</h1>
        <p>
          {this.state.chunk
            ? "AeroFPL may have been updated since you opened it, or the connection dropped. Reloading usually fixes it."
            : "The page hit an error and couldn't be shown. Reloading usually fixes it, and the rest of the site still works."}
        </p>
        <p>
          <button type="button" className="aero-button primary" onClick={() => window.location.reload()}>Reload the page</button>{" "}
          <a href="/">Go to the homepage</a>
        </p>
      </main>
    );
  }
}

// The boundary for the routed page area: moving to another page clears it.
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  return <AppErrorBoundary resetKey={useLocation().pathname}>{children}</AppErrorBoundary>;
}
