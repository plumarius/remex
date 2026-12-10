// The whole screen: the chat, the sidebar, the input and the status bar.
//
//   +-- chat --------------------------------+-- projects ---------+
//   |                                        |                     |
//   +----------------------------------------+---------------------+
//   +-- > input ---------------------------------------------------+
//    status bar

import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import type { InputRenderable } from "@opentui/core";
import { memo, useRef, useState, useSyncExternalStore } from "react";
import { isCommand } from "../core/commands.ts";
import type { ProjectView } from "../core/projects.ts";
import type { ChatLine, Remex } from "../core/remex.ts";
import { shimmerColor, useShimmer } from "./shimmer.ts";
import type { Role, Theme } from "./theme.ts";

/** What the screen calls on remex. */
type RemexView = Pick<Remex, "snapshot" | "subscribe" | "submit" | "quit">;

/** Below this many columns the sidebar hides, and the chat takes the whole width. */
const SIDEBAR_MIN_COLUMNS = 80;
const SIDEBAR_WIDTH = 30;

export function App({ remex, theme }: { remex: RemexView; theme: Theme }) {
  const state = useSyncExternalStore(remex.subscribe, remex.snapshot);
  const { width } = useTerminalDimensions();
  const c = theme.colors;

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") remex.quit();
  });

  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={c.bg}>
      <box flexDirection="row" flexGrow={1}>
        <Chat lines={state.lines} theme={theme} />
        {width >= SIDEBAR_MIN_COLUMNS ? <Sidebar projects={state.projects} theme={theme} /> : null}
      </box>
      <InputBar theme={theme} onSubmit={(line) => remex.submit(line)} />
      <StatusBar theme={theme} />
    </box>
  );
}

/**
 * How each kind of chat line looks. Each kind has its own label word, so color
 * is never the only sign.
 */
const LINE_STYLES: Record<ChatLine["kind"], { label: string; labelColor: Role; textColor: Role }> = {
  you: { label: "you", labelColor: "you", textColor: "text" },
  error: { label: "error", labelColor: "error", textColor: "error" },
  note: { label: "remex", labelColor: "muted", textColor: "text" },
};

function Chat({ lines, theme }: { lines: readonly ChatLine[]; theme: Theme }) {
  const c = theme.colors;
  return (
    <box title=" chat " titleColor={c.muted} border borderStyle="rounded" borderColor={c.border} flexGrow={1} paddingX={1}>
      {lines.length === 0 ? (
        <text fg={c.muted}>Type a line and press Enter. /quit leaves remex.</text>
      ) : (
        <scrollbox stickyScroll stickyStart="bottom" flexGrow={1}>
          {lines.map((line, i) => (
            <ChatRow key={i} line={line} theme={theme} />
          ))}
        </scrollbox>
      )}
    </box>
  );
}

/** One chat line. Lines never change, so a new line leaves the old rows alone. */
const ChatRow = memo(function ChatRow({ line, theme }: { line: ChatLine; theme: Theme }) {
  const style = LINE_STYLES[line.kind];
  return (
    <box flexDirection="row" marginBottom={1}>
      <text width={7} flexShrink={0} fg={theme.colors[style.labelColor]}>
        <strong>{style.label}</strong>
      </text>
      <text flexGrow={1} wrapMode="word" fg={theme.colors[style.textColor]}>
        {line.text}
      </text>
    </box>
  );
});

function Sidebar({ projects, theme }: { projects: readonly ProjectView[]; theme: Theme }) {
  const c = theme.colors;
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
          <box key={project.name} marginBottom={1}>
            <text fg={c.text}>
              <strong>{project.name}</strong>
            </text>
            {project.repo.kind === "problem" ? <text fg={c.warn}>{`  ${project.repo.note}`}</text> : null}
          </box>
        ))}
      </scrollbox>
    </box>
  );
}

const PROMPT = "> ";

function InputBar({ theme, onSubmit }: { theme: Theme; onSubmit: (line: string) => void }) {
  const c = theme.colors;
  // The input owns its text; remex clears it through this ref.
  const input = useRef<InputRenderable>(null);
  // A line that starts with "/" is a command: the prompt turns to the command
  // color, and a band of light sweeps over it once. The "/" itself says it in words.
  const [command, setCommand] = useState(false);
  const center = useShimmer(command && theme.motion ? "command" : null, PROMPT.length);
  const promptColor = command ? c.command : c.you;

  return (
    <box border borderStyle="rounded" borderColor={c.border} backgroundColor={c.panel} height={3} flexDirection="row" paddingX={1}>
      <text flexShrink={0}>
        {[...PROMPT].map((ch, i) => (
          <span key={i} fg={shimmerColor({ index: i, center, base: promptColor, light: c.text })}>
            <strong>{ch}</strong>
          </span>
        ))}
      </text>
      <input
        ref={input}
        focused
        flexGrow={1}
        placeholder="Write to remex, or /quit"
        textColor={c.text}
        focusedTextColor={c.text}
        placeholderColor={c.muted}
        backgroundColor={c.panel}
        focusedBackgroundColor={c.panel}
        onInput={(text) => setCommand(isCommand(text))}
        onSubmit={(line) => {
          onSubmit(line);
          // Clears the text, and calls onInput with "".
          if (input.current) input.current.value = "";
        }}
      />
    </box>
  );
}

function StatusBar({ theme }: { theme: Theme }) {
  const c = theme.colors;
  return (
    <box height={1} flexDirection="row" justifyContent="space-between" paddingX={1}>
      <text fg={c.coach}>
        <strong>remex</strong>
      </text>
      <text fg={c.muted}>Ctrl+C or /quit to leave</text>
    </box>
  );
}
