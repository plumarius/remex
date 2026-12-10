// Starts remex: reads the config, makes the renderer, builds remex, and draws
// the screen.

import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { homedir } from "node:os";
import { remexDir } from "./core/config.ts";
import { readFacts, spawnGh } from "./core/github.ts";
import { loadProjects } from "./core/projects.ts";
import { Remex } from "./core/remex.ts";
import { App } from "./tui/App.tsx";
import { systemClock } from "./shared/day.ts";
import { pickTheme } from "./tui/theme.ts";

/** How often remex reads the facts from GitHub again. */
const REFRESH_MS = 10 * 60 * 1000;

const home = homedir();
// Read the projects while the renderer starts: neither waits for the other.
const startup = loadProjects(remexDir(process.env, home), home);

// Ctrl+C goes through App, so remex quits the same way as with /quit.
const renderer = await createCliRenderer({ exitOnCtrlC: false });
// The terminal says whether its background is dark or light. A terminal that
// does not answer gets the dark theme.
const mode = await renderer.waitForThemeMode(300);

const gh = spawnGh(process.env.REMEX_GH_BIN || "gh");
const remex = new Remex(
  {
    clock: systemClock,
    readFacts: (repo) => readFacts(gh, repo),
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
  },
  await startup,
);

createRoot(renderer).render(<App remex={remex} theme={pickTheme({ noColor: process.env.NO_COLOR, mode })} />);

// The next read starts 10 minutes after this one ends, so two never overlap and
// answers never arrive out of order. refreshFacts never rejects.
const refreshLoop = () => void remex.refreshFacts().then(() => setTimeout(refreshLoop, REFRESH_MS));
refreshLoop();
