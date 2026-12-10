// The sidebar: each project, the focused time of the day, and where it stands on GitHub.
// The current project is marked with ">"; a click on a project selects it.
//
// > honk
//     today: 1h 15m
//     Hosted honk
//     due in 30 days
//     11 of 45 issues closed
//     ━━━━━━──────────────────
//     last change: today

import { type MouseEvent, MouseButton } from "@opentui/core";
import { memo } from "react";
import { ageLine, currentMilestone, dueLine, type FactsState, isLate, issueCount, type Milestone, progressLine } from "../core/facts.ts";
import { durationLine, focusedMinutes, type PomodoroEntry } from "../core/pomodoro.ts";
import type { ProjectName } from "../core/config.ts";
import type { ProjectView } from "../core/projects.ts";
import { repoNote } from "../core/repo.ts";
import type { RemexState } from "../core/remex.ts";
import { clockTime, type Day } from "../shared/day.ts";
import type { Role, Theme } from "./theme.ts";

export const SIDEBAR_WIDTH = 30;
/** The room inside the border, the padding, the indent of a fact, and a scrollbar. */
const BAR_WIDTH = SIDEBAR_WIDTH - 7;

type SidebarProps = Pick<RemexState, "projects" | "facts" | "today" | "current"> & {
  /** The day's pomodoros. */
  pomodoros: readonly PomodoroEntry[];
  /** A click on a project's block: its name, its focused time or its facts. */
  onSelect: (project: ProjectName) => void;
  theme: Theme;
};

/** Memoized: a new chat line does not draw the sidebar again. */
export const Sidebar = memo(function Sidebar({ projects, facts, today, current, pomodoros, onSelect, theme }: SidebarProps) {
  const c = theme.colors;
  const focused = focusedMinutes(pomodoros);
  return (
    <box
      title=" projects "
      titleColor={c.muted}
      border
      borderStyle="rounded"
      borderColor={c.border}
      backgroundColor={c.panel}
      width={SIDEBAR_WIDTH}
      paddingX={1}
    >
      {projects.length === 0 ? <text fg={c.muted}>no projects yet</text> : null}
      {/* A list longer than the screen scrolls, so no project box shrinks to fit. */}
      <scrollbox flexGrow={1}>
        {projects.map((project) => (
          <box
            key={project.name}
            marginBottom={1}
            // The left button only: a right or middle click selects nothing.
            // A click on the current one has nothing to change.
            onMouseDown={(event: MouseEvent) => {
              if (event.button === MouseButton.LEFT && project.name !== current) onSelect(project.name);
            }}
          >
            <text fg={project.name === current ? c.command : c.text}>
              <strong>{`${project.name === current ? ">" : " "} ${project.name}`}</strong>
            </text>
            <FocusedToday minutes={focused.get(project.name) ?? 0} theme={theme} />
            <ProjectFacts project={project} facts={facts.get(project.name)} today={today} theme={theme} />
          </box>
        ))}
      </scrollbox>
    </box>
  );
});

/** "today: 1h 15m", the focused time of the day. A cut under one minute says nothing, so 0 shows no line. */
function FocusedToday({ minutes, theme }: { minutes: number; theme: Theme }) {
  return minutes > 0 ? <Fact text={`today: ${durationLine(minutes)}`} color="good" theme={theme} /> : null;
}

/** One fact, indented under the project name. A long one wraps, and stays indented. */
function Fact({ text, color, theme }: { text: string; color: Role; theme: Theme }) {
  return (
    <box paddingLeft={2}>
      <text fg={theme.colors[color]} wrapMode="word">
        {text}
      </text>
    </box>
  );
}

function ProjectFacts({
  project,
  facts,
  today,
  theme,
}: {
  project: ProjectView;
  facts: FactsState | undefined;
  today: Day;
  theme: Theme;
}) {
  if (project.repo.kind !== "github") return <Fact text={repoNote(project.repo)} color="warn" theme={theme} />;
  if (facts === undefined || facts.kind === "reading") return <Fact text="reading GitHub..." color="muted" theme={theme} />;
  if (facts.kind === "failed") return <Problem heading="cannot read GitHub:" error={facts.error} theme={theme} />;

  const { openMilestones, lastChange } = facts.facts;
  const milestone = currentMilestone(openMilestones);
  const late = milestone !== null && isLate(milestone.due, today);
  return (
    <>
      {milestone ? (
        <>
          <Fact text={milestone.title} color="text" theme={theme} />
          <Fact text={dueLine(milestone.due, today)} color={late ? "warn" : "muted"} theme={theme} />
          <Fact text={progressLine(milestone)} color="muted" theme={theme} />
          <ProgressBar milestone={milestone} theme={theme} />
        </>
      ) : (
        <Fact text="no milestone" color="muted" theme={theme} />
      )}
      <Fact text={`last change: ${ageLine(lastChange, today)}`} color="muted" theme={theme} />
      {facts.stale !== null ? (
        <Problem heading={`stale since ${clockTime(facts.readAt)}:`} error={facts.stale} theme={theme} />
      ) : null}
    </>
  );
}

/** A heading and an error under it, both in the warning color. */
function Problem({ heading, error, theme }: { heading: string; error: string; theme: Theme }) {
  return (
    <>
      <Fact text={heading} color="warn" theme={theme} />
      <Fact text={error} color="warn" theme={theme} />
    </>
  );
}

/** The closed part of the milestone as a bar. The line above says the same in words. */
function ProgressBar({ milestone, theme }: { milestone: Milestone; theme: Theme }) {
  const total = issueCount(milestone);
  const filled = total === 0 ? 0 : Math.round((milestone.closed / total) * BAR_WIDTH);
  return (
    <text paddingLeft={2}>
      <span fg={theme.colors.good}>{"━".repeat(filled)}</span>
      <span fg={theme.colors.border}>{"─".repeat(BAR_WIDTH - filled)}</span>
    </text>
  );
}
