// Desktop notifications when a pomodoro or a break ends. remex does not talk
// to the operating system: it asks the terminal to show them, through
// OpenTUI's renderer.triggerNotification (index.tsx passes it in). A terminal
// that cannot show them ignores the request, and the chat line still says it.

import { safeLine } from "../shared/safeText.ts";
import type { TimerEvent } from "./pomodoro.ts";

/** Sends one notification. Returns false when the terminal cannot show it. */
export type SendNotification = (message: string, title: string) => boolean;

/** Notification banners show only a few lines. */
const MAX_BODY = 200;

/**
 * The title and the text for `event`. The intention is text the user typed:
 * it goes in without escape sequences and control characters.
 *
 *   work done  -> { title: "remex", body: 'Pomodoro done: honk, "server login"' }
 *   break done -> { title: "remex", body: "Break is over" }
 */
export function notificationFor(event: TimerEvent): { title: string; body: string } {
  switch (event.kind) {
    case "work done": {
      const intention = safeLine(event.intention).trim();
      if (intention === "") return { title: "remex", body: `Pomodoro done: ${event.project}` };
      // By characters, not UTF-16 units, so an emoji is never cut in half.
      const chars = [...`Pomodoro done: ${event.project}, "${intention}"`];
      const body = chars.length > MAX_BODY ? `${chars.slice(0, MAX_BODY - 4).join("")}..."` : chars.join("");
      return { title: "remex", body };
    }
    case "break done":
      return { title: "remex", body: "Break is over" };
    default:
      return event satisfies never;
  }
}
