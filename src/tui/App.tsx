// The whole screen: the chat, the sidebar, the input and the status bar.
//
//   +-- chat --------------------------------+-- projects ---------+
//   |                                        |                     |
//   +----------------------------------------+---------------------+
//   +-- > input ---------------------------------------------------+
//    status bar

import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react";
import { type ColorInput, type InputRenderable, SyntaxStyle } from "@opentui/core";
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { argsHint, isCommand } from "../core/commands.ts";
import { timerLine } from "../core/pomodoro.ts";
import type { ChatLine, Remex } from "../core/remex.ts";
import { shimmerColor, useShimmer } from "./shimmer.ts";
import { markdownStyles } from "./markdown.ts";
import { Sidebar } from "./Sidebar.tsx";
import type { Role, Theme } from "./theme.ts";

/** What the screen calls on remex. */
type RemexView = Pick<Remex, "snapshot" | "subscribe" | "submit" | "quit">;

/** Below this many columns the sidebar hides, and the chat takes the whole width. */
const SIDEBAR_MIN_COLUMNS = 80;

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
        {width >= SIDEBAR_MIN_COLUMNS ? (
          <Sidebar
            projects={state.projects}
            facts={state.facts}
            today={state.today}
            pomodoros={state.pomodoros.entries}
            theme={theme}
          />
        ) : null}
      </box>
      <InputBar theme={theme} onSubmit={(line) => remex.submit(line)} />
      <StatusBar thinking={state.turnsRunning > 0} timer={timerLine(state.timer, state.now)} theme={theme} />
    </box>
  );
}

/**
 * How each kind of chat line looks. Each kind has its own label word, so color
 * is never the only sign.
 */
const LINE_STYLES: Record<ChatLine["kind"], { label: string; labelColor: Role; textColor: Role }> = {
  you: { label: "you", labelColor: "you", textColor: "text" },
  coach: { label: "coach", labelColor: "coach", textColor: "text" },
  error: { label: "error", labelColor: "error", textColor: "error" },
  note: { label: "remex", labelColor: "muted", textColor: "text" },
};

/** Memoized: the countdown changes once a second, and the chat does not draw again for it. */
const Chat = memo(function Chat({ lines, theme }: { lines: readonly ChatLine[]; theme: Theme }) {
  const c = theme.colors;
  const markdown = useMarkdownStyle(theme);
  return (
    <box title=" chat " titleColor={c.muted} border borderStyle="rounded" borderColor={c.border} flexGrow={1} paddingX={1}>
      {lines.length === 0 ? (
        <text fg={c.muted}>Type a line and press Enter. /pomodoro starts a timer, /quit leaves remex.</text>
      ) : (
        <scrollbox stickyScroll stickyStart="bottom" flexGrow={1}>
          {lines.map((line, i) => (
            <ChatRow key={i} line={line} theme={theme} markdown={markdown} />
          ))}
        </scrollbox>
      )}
    </box>
  );
});

/** The markdown style for this theme, built once and freed when the theme changes. */
function useMarkdownStyle(theme: Theme): SyntaxStyle {
  const renderer = useRenderer();
  const style = useMemo(() => SyntaxStyle.fromStyles(markdownStyles(theme.colors), renderer.nativeScene), [theme, renderer]);
  useEffect(() => () => style.destroy(), [style]);
  return style;
}

/**
 * One chat line. Only a line that changed draws again, such as the coach's
 * answer while it streams. The coach writes markdown, drawn with its marks
 * hidden; the other lines are plain text.
 */
const ChatRow = memo(function ChatRow({ line, theme, markdown }: { line: ChatLine; theme: Theme; markdown: SyntaxStyle }) {
  const style = LINE_STYLES[line.kind];
  return (
    <box flexDirection="row" marginBottom={1}>
      <text width={7} flexShrink={0} fg={theme.colors[style.labelColor]}>
        <strong>{style.label}</strong>
      </text>
      {line.kind === "coach" ? (
        <markdown
          // Without flexBasis 0 the block starts at the width of its text, and
          // then never fits the room beside the label and the scrollbar: the
          // end of each long line is cut off.
          flexGrow={1}
          flexBasis={0}
          content={line.text}
          streaming={line.streaming === true}
          syntaxStyle={markdown}
          conceal
          fg={theme.colors[style.textColor]}
          tableOptions={{ style: "columns" }}
        />
      ) : (
        <text flexGrow={1} wrapMode="word" fg={theme.colors[style.textColor]}>
          {line.text}
        </text>
      )}
    </box>
  );
});

const PROMPT = "> ";
/** The padding before the prompt. An absolute child counts from inside the border. */
const INPUT_PADDING = 1;

function InputBar({ theme, onSubmit }: { theme: Theme; onSubmit: (line: string) => void }) {
  const c = theme.colors;
  // The input owns its text; remex clears it through this ref.
  const input = useRef<InputRenderable>(null);
  const [text, setText] = useState("");
  // A line that starts with "/" is a command: the prompt turns to the command
  // color, and a band of light sweeps over it once. The "/" itself says it in words.
  const command = isCommand(text);
  const center = useShimmer(command && theme.motion ? "command" : null, PROMPT.length);
  const promptColor = command ? c.command : c.you;

  return (
    <box border borderStyle="rounded" borderColor={c.border} backgroundColor={c.panel} height={3} flexDirection="row" paddingX={1}>
      <text flexShrink={0}>
        <strong>
          <ShimmerText text={PROMPT} center={center} base={promptColor} light={c.text} />
        </strong>
      </text>
      <ArgsHint text={text} input={input.current} theme={theme} />
      <input
        ref={input}
        focused
        flexGrow={1}
        placeholder="Write to remex, or /pomodoro, /stop, /quit"
        textColor={c.text}
        focusedTextColor={c.text}
        placeholderColor={c.muted}
        backgroundColor={c.panel}
        focusedBackgroundColor={c.panel}
        onInput={setText}
        onSubmit={(line) => {
          onSubmit(line);
          // Clears the text, and calls onInput with "".
          if (input.current) input.current.value = "";
        }}
      />
    </box>
  );
}

/**
 * The rest of a command, dimmed after the cursor, such as " <intention>" after
 * "/pomodoro honk". It shows only while the cursor is at the end of the text
 * and the hint fits: the input scrolls once the text fills it.
 */
function ArgsHint({ text, input, theme }: { text: string; input: InputRenderable | null; theme: Theme }) {
  // The input's own width is not laid out yet while this draws: the terminal's is.
  const room = useTerminalDimensions().width - 2 * (INPUT_PADDING + 1) - PROMPT.length;
  const hint = argsHint(text);
  if (hint === null || input === null) return null;
  const cursor = input.visualCursor;
  if (cursor.logicalCol !== text.length) return null;
  if (cursor.visualCol + hint.length > room) return null;
  return (
    <box position="absolute" top={0} left={INPUT_PADDING + PROMPT.length + cursor.visualCol} height={1} zIndex={10}>
      <text fg={theme.colors.muted}>{hint}</text>
    </box>
  );
}

const THINKING = "coach is thinking";

function StatusBar({ thinking, timer, theme }: { thinking: boolean; timer: string | null; theme: Theme }) {
  const c = theme.colors;
  // While the coach thinks, a band of light sweeps over the words, again and again.
  const center = useShimmer(thinking && theme.motion ? "thinking" : null, THINKING.length, { loop: true });
  return (
    <box height={1} flexDirection="row" justifyContent="space-between" paddingX={1}>
      <text>
        <span fg={c.coach}>
          <strong>remex</strong>
        </span>
        {timer !== null ? <span fg={c.good}>{`  ${timer}`}</span> : null}
        {thinking ? (
          <>
            {"  "}
            <ShimmerText text={THINKING} center={center} base={c.muted} light={c.text} />
          </>
        ) : null}
      </text>
      {/* A running timer needs the room more than the reminder does. */}
      {timer === null ? <text fg={c.muted}>Ctrl+C or /quit to leave</text> : null}
    </box>
  );
}

/** `text`, one span per character, colored by the shimmer band at `center`. */
function ShimmerText({ text, center, base, light }: { text: string; center: number | null; base: ColorInput; light: ColorInput }) {
  return [...text].map((ch, i) => (
    <span key={i} fg={shimmerColor({ index: i, center, base, light })}>
      {ch}
    </span>
  ));
}
