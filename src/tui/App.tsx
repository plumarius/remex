// The whole screen: the chat, the sidebar, the input and the status bar.
//
//   +-- chat --------------------------------+-- projects ---------+
//   |                                        |                     |
//   +----------------------------------------+                     |
//   +-- > input -----------------------------+                     |
//   +----------------------------------------+---------------------+
//    status bar

import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react";
import { type ColorInput, SyntaxStyle, type TextareaRenderable } from "@opentui/core";
import { memo, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { argsHint, type Completion, type CompletionSources, completions, isCommand } from "../core/commands.ts";
import { timerLine } from "../core/pomodoro.ts";
import type { ChatLine, Remex } from "../core/remex.ts";
import { type HistorySpot, shownLine, step } from "./history.ts";
import { INPUT_KEYS, inputAction, pastedText } from "./input.ts";
import { shimmerColor, useShimmer } from "./shimmer.ts";
import { markdownStyles } from "./markdown.ts";
import { SIDEBAR_WIDTH, Sidebar } from "./Sidebar.tsx";
import { CompletionList } from "./CompletionList.tsx";
import type { Role, Theme } from "./theme.ts";

/** What the screen calls on remex. */
type RemexView = Pick<Remex, "snapshot" | "subscribe" | "submit" | "quit" | "selectProject">;

/** Below this many columns the sidebar hides, and the chat takes the whole width. */
const SIDEBAR_MIN_COLUMNS = 80;

export function App({ remex, theme }: { remex: RemexView; theme: Theme }) {
  const state = useSyncExternalStore(remex.subscribe, remex.snapshot);
  const { width } = useTerminalDimensions();
  const c = theme.colors;
  const sidebar = width >= SIDEBAR_MIN_COLUMNS;
  const sources = useMemo(() => ({ projects: state.projects.map((project) => project.name) }), [state.projects]);

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") remex.quit();
  });

  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={c.bg}>
      <box flexDirection="row" flexGrow={1}>
        <box flexDirection="column" flexGrow={1}>
          <Chat lines={state.lines} theme={theme} />
          <InputBar
            width={sidebar ? width - SIDEBAR_WIDTH : width}
            history={state.history}
            sources={sources}
            theme={theme}
            onSubmit={(line) => remex.submit(line)}
          />
        </box>
        {sidebar ? (
          <Sidebar
            projects={state.projects}
            facts={state.facts}
            today={state.today}
            current={state.current}
            pomodoros={state.pomodoros.entries}
            onSelect={remex.selectProject}
            theme={theme}
          />
        ) : null}
      </box>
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
        <text fg={c.muted}>Type a line and press Enter. Ctrl+J starts a new line. /pomodoro starts a timer, /quit leaves remex.</text>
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

/** The input grows with its text up to this many lines, and a quarter of the screen. */
const MAX_INPUT_LINES = 6;

/**
 * The input, under the chat and as wide as it. Long text wraps, and the box
 * grows with it. Enter sends; Shift+Enter, Ctrl+Enter, Alt+Enter and Ctrl+J
 * start a new line (see input.ts). Up and Down move through the sent lines.
 * Tab completes a command or a project (see completeKey).
 */
function InputBar({
  width,
  history,
  sources,
  theme,
  onSubmit,
}: {
  width: number;
  history: readonly string[];
  sources: CompletionSources;
  theme: Theme;
  onSubmit: (text: string) => void;
}) {
  const c = theme.colors;
  // The textarea owns its text; this copy draws the prompt and the hint.
  const input = useRef<TextareaRenderable>(null);
  const [text, setText] = useState("");
  // The hint follows the cursor, so a cursor move draws again.
  const [, cursorMoved] = useReducer((n: number) => n + 1, 0);
  // Where Up and Down are in the sent lines. A ref: moving draws nothing by itself.
  const spot = useRef<HistorySpot>(null);
  // The Tab list while it is open. A ref, so several keys in a row see each
  // other's changes; a change draws again through cursorMoved.
  const choice = useRef<Choice | null>(null);
  const maxLines = Math.max(1, Math.min(MAX_INPUT_LINES, Math.floor(useTerminalDimensions().height / 4)));
  // A line that starts with "/" is a command: the prompt turns to the command
  // color, and a band of light sweeps over it once. The "/" itself says it in words.
  const command = isCommand(text);
  const center = useShimmer(command && theme.motion ? "command" : null, PROMPT.length);
  const promptColor = command ? c.command : c.you;
  // The input is the one place to type, so a key always brings the focus back.
  // index.tsx turns off focus on click; this covers any other way to lose it.
  useKeyboard(() => {
    if (input.current && !input.current.focused) input.current.focus();
  });

  return (
    <box border borderStyle="rounded" borderColor={c.border} backgroundColor={c.panel} flexShrink={0} flexDirection="row" paddingX={1}>
      <text flexShrink={0}>
        <strong>
          <ShimmerText text={PROMPT} center={center} base={promptColor} light={c.text} />
        </strong>
      </text>
      {choice.current ? (
        <CompletionList
          matches={choice.current.matches}
          selected={choice.current.selected}
          anchor={INPUT_PADDING + PROMPT.length + choice.current.column}
          // An absolute child counts from inside the border: -1 is the input's
          // top border, and -2 the chat's bottom border.
          above={-2}
          maxWidth={width - 2}
          theme={theme}
        />
      ) : null}
      <ArgsHint text={text} input={input.current} room={width - 2 * (INPUT_PADDING + 1) - PROMPT.length} theme={theme} />
      <textarea
        ref={input}
        focused
        flexGrow={1}
        minHeight={1}
        maxHeight={maxLines}
        wrapMode="word"
        keyBindings={INPUT_KEYS}
        // 43 characters: one line in an 80 column terminal, beside the sidebar.
        placeholder="Write to remex, or /pomodoro, /close, /quit"
        textColor={c.text}
        focusedTextColor={c.text}
        placeholderColor={c.muted}
        backgroundColor={c.panel}
        focusedBackgroundColor={c.panel}
        onContentChange={() => {
          const now = input.current?.plainText ?? "";
          // The list is open only while the input holds its selected match:
          // any edit, typed or pasted, goes on from the match and closes it.
          const open = choice.current;
          if (open && open.matches[open.selected]?.line !== now) choice.current = null;
          setText(now);
        }}
        onCursorChange={cursorMoved}
        onPaste={(event) => {
          // Some terminals paste line breaks as "\r": insert the text cleaned.
          event.preventDefault();
          input.current?.insertText(pastedText(event.bytes));
        }}
        onKeyDown={(key) => {
          if (!input.current) return;
          const before = choice.current;
          if (completeKey(input.current, key, choice, sources)) key.preventDefault();
          if (choice.current !== before) cursorMoved();
          if (key.defaultPrevented) return;
          if (key.name !== "up" && key.name !== "down") return;
          if (key.ctrl || key.meta || key.shift) return;
          const direction = key.name === "up" ? "older" : "newer";
          if (moveInHistory(input.current, history, spot, direction)) key.preventDefault();
        }}
        onSubmit={() => {
          if (!input.current) return;
          spot.current = null;
          onSubmit(input.current.plainText);
          input.current.setText("");
        }}
      />
    </box>
  );
}

/** The Tab list while it is open: the matches, the one in the input, and what was typed before Tab. */
interface Choice {
  matches: readonly Completion[];
  selected: number;
  typed: { text: string; cursor: number };
  /** The column of the word in the input's text area, where the labels line up. */
  column: number;
}

/**
 * Tab completion in the input, as in honk. Tab and Shift+Tab complete the
 * word at the cursor: one match goes in at once, and with several the best
 * goes in and the list opens. While it is open, Tab, Shift+Tab, Up and Down
 * put the next or previous match in; Enter closes the list and keeps the
 * match; Esc puts back what was typed; any other key closes it and goes on.
 * Tab never types a tab. Returns whether it took the key.
 */
function completeKey(
  box: TextareaRenderable,
  key: { name: string; shift: boolean; ctrl: boolean; meta: boolean },
  choice: { current: Choice | null },
  sources: CompletionSources,
): boolean {
  const open = choice.current;
  if (open) {
    const move = key.name === "tab" ? (key.shift ? -1 : 1) : key.name === "up" ? -1 : key.name === "down" ? 1 : 0;
    if (move !== 0 && !key.ctrl && !key.meta) {
      const selected = (open.selected + move + open.matches.length) % open.matches.length;
      choice.current = { ...open, selected };
      putIn(box, open.matches[selected]!.line, open.matches[selected]!.cursor);
      return true;
    }
    choice.current = null;
    if (key.name === "escape") {
      putIn(box, open.typed.text, open.typed.cursor);
      return true;
    }
    // The send key only closes the list. The keys that start a new line still do.
    return inputAction(key) === "submit";
  }
  if (key.name !== "tab" || key.ctrl || key.meta) return false;
  const text = box.plainText;
  const cursor = box.editBuffer.cellOffsetToStringIndex(box.cursorOffset);
  const matches = completions(text, cursor, sources);
  const best = key.shift ? matches.at(-1) : matches[0];
  if (!best) return true;
  // The word starts this many cells left of the cursor, on the cursor's row.
  const column = box.visualCursor.visualCol - Bun.stringWidth(text.slice(best.start, cursor));
  putIn(box, best.line, best.cursor);
  if (matches.length > 1) {
    choice.current = { matches, selected: key.shift ? matches.length - 1 : 0, typed: { text, cursor }, column };
  }
  return true;
}

/** Puts `text` in the input, with the cursor at the UTF-16 index `cursor`. */
function putIn(box: TextareaRenderable, text: string, cursor: number): void {
  box.setText(text);
  box.cursorOffset = box.editBuffer.stringIndexToCellOffset(cursor);
}

/**
 * Up or Down in the input. A sent line brought back, and not edited, steps
 * straight to the next one. Any other text is the user's own: in a text of
 * several rows the key moves the cursor between rows as usual. On the top row
 * Up first goes to the start of the text, and only a second Up shows the line
 * before; Down, the same at the bottom. So one key never throws a typed text
 * away. A line brought back has the cursor at its end. Returns whether it
 * took the key.
 */
function moveInHistory(
  box: TextareaRenderable,
  history: readonly string[],
  spot: { current: HistorySpot },
  direction: "older" | "newer",
): boolean {
  if (shownLine(history, spot.current) !== box.plainText) {
    const row = box.scrollY + box.visualCursor.visualRow;
    const lastRow = box.editorView.getTotalVirtualLineCount() - 1;
    if (direction === "older" ? row > 0 : row < lastRow) return false;
    const before = box.cursorOffset;
    if (direction === "older") box.gotoBufferHome();
    else box.gotoBufferEnd();
    if (box.cursorOffset !== before) return true;
  }
  const next = step(history, spot.current, box.plainText, direction);
  if (next === null) return true;
  spot.current = next.spot;
  box.setText(next.text);
  box.gotoBufferEnd();
  return true;
}

/**
 * The rest of a command, dimmed after the cursor, such as " <intention>" after
 * "/pomodoro honk". It shows only while the cursor is at the end of a one-line
 * text and the hint fits on the cursor's row. `room` is the width of the text.
 */
function ArgsHint({ text, input, room, theme }: { text: string; input: TextareaRenderable | null; room: number; theme: Theme }) {
  const hint = argsHint(text);
  if (hint === null || input === null || text.includes("\n")) return null;
  const cursor = input.visualCursor;
  if (cursor.logicalCol !== text.length) return null;
  if (cursor.visualCol + hint.length > room) return null;
  return (
    <box position="absolute" top={cursor.visualRow} left={INPUT_PADDING + PROMPT.length + cursor.visualCol} height={1} zIndex={10}>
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
