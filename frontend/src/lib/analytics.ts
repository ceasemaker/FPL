// Amplitude: page views, sessions and clicks (autocapture) plus named events.
// Session Replay is not installed: we want counts, not recordings.
//
// Pages import `track` from here. The SDK is fetched as its own script after
// the page starts, so it does not weigh down the main one; events fired before
// it arrives are queued (see analyticsCore.ts). Crawlers and builds without a
// key never download it at all.
import { createDebouncer, createEventQueue, isBot, scrubUrlProps, type EventProps } from "./analyticsCore.ts";

const queue = createEventQueue();

/** Record a named event. Properties pass the privacy guard in analyticsCore.ts. */
export function track(name: string, props?: EventProps): void {
  queue.track(name, props);
}

/** Like `track`, but a burst of calls (typing in a search box) sends one event. */
export const trackDebounced = createDebouncer(track);

let started = false;

export function initAnalytics(): void {
  if (started) return;
  started = true;
  const amplitudeKey = import.meta.env.VITE_AMPLITUDE_API_KEY;
  if (typeof navigator !== "undefined" && isBot(navigator.userAgent, navigator.webdriver)) {
    // No analytics for crawlers.
    queue.disable();
  } else if (!amplitudeKey) {
    console.error("[amplitude] VITE_AMPLITUDE_API_KEY is not set — no events will be sent");
    queue.disable();
  } else {
    import("@amplitude/analytics-browser")
      .then((amplitude) => {
        // Registered before init: the SDK holds its first page view until
        // plugins added here are in place.
        amplitude.add({
          name: "aerofpl-private-url-values",
          type: "enrichment",
          execute: async (event) => {
            scrubUrlProps(event.event_properties as Record<string, unknown> | undefined);
            return event;
          },
        });
        amplitude.init(amplitudeKey, { serverZone: "US", autocapture: true });
        queue.attach((name, props, time) => { amplitude.track(name, props, { time }); });
      })
      .catch(() => queue.disable()); // Blocked or offline: the site works without it.
  }
}
