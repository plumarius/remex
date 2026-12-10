// Starts remex: makes the renderer, builds remex, and draws the screen.

import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { Remex } from "./core/remex.ts";
import { App } from "./tui/App.tsx";
import { pickTheme } from "./tui/theme.ts";

// Ctrl+C goes through App, so remex quits the same way as with /quit.
const renderer = await createCliRenderer({ exitOnCtrlC: false });
// The terminal says whether its background is dark or light. A terminal that
// does not answer gets the dark theme.
const mode = await renderer.waitForThemeMode(300);

const remex = new Remex({
  quit() {
    renderer.destroy();
    // destroy() gives the terminal back in a later step: wait for it.
    renderer.closed.then(
      () => process.exit(0),
      (err) => {
        console.error(`remex: could not restore the terminal: ${err}`);
        process.exit(1);
      },
    );
  },
});

createRoot(renderer).render(<App remex={remex} theme={pickTheme({ noColor: process.env.NO_COLOR, mode })} />);
