// Starts remex: reads the config, makes the renderer, builds remex and its
// coach, and draws the screen.

import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { homedir } from "node:os";
import { join } from "node:path";
import COACH_RULES from "./coach-prompt.md" with { type: "text" };
import { spawnClaude } from "./core/claude.ts";
import { Coach } from "./core/coach.ts";
import { systemPrompt } from "./core/coachPrompt.ts";
import { remexDir } from "./core/config.ts";
import { readIfThere } from "./core/dataFiles.ts";
import { NOTES_FILE, notesOf } from "./core/files.ts";
import { createIssue, createMilestone, readDayWork, readFacts, readMainCi, readMilestoneIssues, readPulls, spawnGh } from "./core/github.ts";
import { readLocalWork } from "./core/localWork.ts";
import { PomodoroStore } from "./core/pomodoroStore.ts";
import { InputHistoryStore } from "./core/inputHistory.ts";
import { CurrentProjectStore } from "./core/currentProject.ts";
import { loadProjects, settingsOf } from "./core/projects.ts";
import { ProposalStore } from "./core/proposal.ts";
import { Remex } from "./core/remex.ts";
import { App } from "./tui/App.tsx";
import { systemClock } from "./shared/day.ts";
import { pickTheme } from "./tui/theme.ts";

/** How often remex reads the facts from GitHub again. */
const REFRESH_MS = 10 * 60 * 1000;

const home = homedir();
const dir = remexDir(process.env, home);
// Read the projects while the renderer starts: neither waits for the other.
const loading = loadProjects(dir, home);
const notes = await readNotes(dir);

// Ctrl+C goes through App, so remex quits the same way as with /quit.
// A click does not move the focus: the input keeps it, so typing always works.
// A dialog, if remex ever has one, focuses itself in code.
const renderer = await createCliRenderer({ exitOnCtrlC: false, autoFocus: false });
// The terminal says whether its background is dark or light. A terminal that
// does not answer gets the dark theme.
const mode = await renderer.waitForThemeMode(300);

const { startup, folders } = await loading;
const { coach: coachSettings } = settingsOf(startup);
const coach = new Coach({
  dir,
  claude: spawnClaude({
    bin: process.env.REMEX_CLAUDE_BIN || "claude",
    cwd: dir,
    model: coachSettings.model,
    systemPrompt: systemPrompt({ rules: COACH_RULES, notes, locale: coachSettings.language, dir, projects: folders }),
    folders: folders.flatMap((project) => project.folders),
  }),
});

const gh = spawnGh(process.env.REMEX_GH_BIN || "gh");
const remex = await Remex.start(
  {
    clock: systemClock,
    readFacts: (repo) => readFacts(gh, repo),
    readMainCi: (repo) => readMainCi(gh, repo),
    readPulls: (repo) => readPulls(gh, repo),
    readMilestoneIssues: (repo, milestone) => readMilestoneIssues(gh, repo, milestone),
    readLocalWork: (clone) => readLocalWork(clone, home),
    readDayWork: (repo, range) => readDayWork(gh, repo, range),
    createMilestone: (repo, milestone) => createMilestone(gh, repo, milestone),
    createIssue: (repo, issue) => createIssue(gh, repo, issue),
    coach,
    pomodoros: new PomodoroStore(dir),
    history: new InputHistoryStore(dir),
    current: new CurrentProjectStore(dir),
    proposals: new ProposalStore(dir),
    notify(message, title) {
      // It throws when the session is closing or the output is full. A banner
      // that cannot show is like a terminal without banners: the chat line
      // still says it, and remex must not stop for it.
      try {
        return renderer.triggerNotification(message, title);
      } catch {
        return false;
      }
    },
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
  startup,
);

createRoot(renderer).render(<App remex={remex} theme={pickTheme({ noColor: process.env.NO_COLOR, mode })} />);

// The pomodoro timer moves once a second.
setInterval(() => remex.tick(), 1000);

// The next read starts 10 minutes after this one ends, so two never overlap and
// answers never arrive out of order. refreshFacts never rejects.
const refreshLoop = () => void remex.refreshFacts().then(() => setTimeout(refreshLoop, REFRESH_MS));
// The first read of the facts is part of the opening, which needs its numbers.
void remex.open().then(() => setTimeout(refreshLoop, REFRESH_MS));

/**
 * The developer's notes in me.md, or null when there are none. It runs before
 * the screen starts, so a file remex cannot read stops it with a plain message.
 */
async function readNotes(dir: string): Promise<string | null> {
  const file = join(dir, NOTES_FILE);
  try {
    return notesOf(await readIfThere(file));
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    console.error(`remex: cannot read '${file}': ${error.code ?? error.message}`);
    process.exit(1);
  }
}
