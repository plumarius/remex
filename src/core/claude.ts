// Runs one turn of the `claude` CLI, headless, with the user's own Claude Code
// login, and streams the answer. Built after scribe's app/conversation.ts.
//
// The coach may read and write files in REMEX_DIR. It may also read, but never
// change, the folders of every project: each project's path and its 'read'
// folders. Secret files, .git and node_modules stay closed to it everywhere.
// Nothing else: no shell, no git or gh, no network. remex gathers every fact
// with its own code.

import { resolve } from "node:path";

/** How one attempt at a turn ended. */
export type Attempt =
  | { ok: true; text: string }
  /** "stale session": the session to resume does not exist, so a new one may work. */
  | { ok: false; reason: "stale session" | "other"; error: string };

export interface AttemptInput {
  prompt: string;
  sessionId: string;
  /** Resume `sessionId`, or start a new session with that id. */
  session: "resume" | "new";
  /** Called with each piece of the answer as it arrives. */
  onText: (text: string) => void;
  /** The text so far was only narration before a tool call, such as "I'll read the file first.": drop it. */
  onReset: () => void;
  /** Aborted when remex quits: the process stops. */
  signal: AbortSignal;
}

/** Runs one attempt. The real one spawns `claude`; tests pass a fake. */
export type Claude = (input: AttemptInput) => Promise<Attempt>;

/** The tools the coach gets: files only. */
const TOOLS = "Read,Glob,Grep,Edit,Write";

/**
 * Files the coach never reads, in any folder. A Read rule also hides them
 * from Glob and Grep. Glob does not skip what git ignores, so .git and
 * node_modules are closed here too.
 */
const CLOSED_FILES = [
  "Read(**/.env*)",
  "Read(**/*.pem)",
  "Read(**/*.key)",
  "Read(**/id_rsa*)",
  "Read(**/id_ed25519*)",
  "Read(**/.git/**)",
  "Read(**/node_modules/**)",
];

/**
 * Environment for every run, so a coach turn sends and keeps as little as
 * possible beyond the model call: no telemetry, and no facts saved into
 * Claude Code's own memory.
 */
const PRIVACY_ENV = {
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
};

/** The parts of claude's stream-json events that remex reads. */
interface StreamEvent {
  type?: string;
  event?: {
    type?: string;
    delta?: { type?: string; text?: string };
    content_block?: { type?: string };
  };
  result?: string;
  is_error?: boolean;
}

export function spawnClaude({
  bin,
  cwd,
  model,
  systemPrompt,
  folders,
}: {
  /** The program: "claude", or REMEX_CLAUDE_BIN such as dev/fakeclaude. */
  bin: string;
  /** REMEX_DIR: the only folder the coach can touch. */
  cwd: string;
  model: string;
  systemPrompt: string;
  /** Full paths of the project folders the coach may read but not change. */
  folders: readonly string[];
}): Claude {
  const readOnly = [...new Set(folders)];
  const addDirs = readOnly.flatMap((folder) => ["--add-dir", folder]);
  // A deny wins over acceptEdits, and an Edit rule covers Write too, so the
  // project folders are read only. "//" starts a full path.
  const denies = [...CLOSED_FILES, ...readOnly.map((folder) => `Edit(/${folder}/**)`)];
  // claude runs in `cwd`, and Bun finds a relative program path from there:
  // make "dev/fakeclaude" a full path from where remex started. A bare name
  // such as "claude" is looked up in PATH.
  const program = bin.includes("/") ? resolve(bin) : bin;
  return async ({ prompt, sessionId, session, onText, onReset, signal }) => {
    let proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
    try {
      proc = Bun.spawn(
        [
          program,
          "-p",
          prompt,
          "--output-format",
          "stream-json",
          "--include-partial-messages",
          "--verbose", // stream-json needs it with -p
          "--model",
          model,
          "--system-prompt",
          systemPrompt,
          // Restricted: the file tools work only inside the working folder and
          // the added folders, and the user's own Claude Code settings do not apply.
          "--restricted",
          ...addDirs,
          // Only these tools exist for the coach. Without Bash it cannot run
          // a command, and without WebFetch or WebSearch it cannot reach the network.
          "--tools",
          TOOLS,
          // Edits inside the working folder go through without a question.
          "--permission-mode",
          "acceptEdits",
          "--disallowedTools",
          ...denies,
          // Anything else that would ask is denied: -p has no one to answer.
          "--permission-prompts",
          "none",
          // None of the user's MCP servers, skills or slash commands.
          "--strict-mcp-config",
          "--disable-slash-commands",
          ...(session === "resume" ? ["--resume", sessionId] : ["--session-id", sessionId]),
        ],
        { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...PRIVACY_ENV } },
      );
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      const help =
        error.code === "ENOENT"
          ? `cannot run '${bin}'. Is Claude Code installed? Install it, or set REMEX_CLAUDE_BIN to its path.`
          : `cannot run '${bin}': ${error.message}`;
      return { ok: false, reason: "other", error: help };
    }

    const kill = () => proc.kill();
    if (signal.aborted) kill();
    signal.addEventListener("abort", kill, { once: true });
    const stderr = new Response(proc.stderr).text();

    let text = "";
    let afterTool = false;
    let result: StreamEvent | null = null;
    for await (const line of lines(proc.stdout)) {
      const event = parseEvent(line);
      if (event === null) continue;
      const inner = event.type === "stream_event" ? event.event : undefined;
      if (inner?.type === "content_block_start" && inner.content_block?.type === "tool_use") {
        afterTool = true;
      } else if (inner?.type === "content_block_delta" && inner.delta?.type === "text_delta" && inner.delta.text) {
        // Text after a tool call starts the real answer: drop the narration before it.
        if (afterTool && text !== "") {
          text = "";
          onReset();
        }
        afterTool = false;
        text += inner.delta.text;
        onText(inner.delta.text);
      } else if (event.type === "result") {
        result = event;
      }
    }

    const code = await proc.exited;
    signal.removeEventListener("abort", kill);
    if (code === 0 && result && !result.is_error) {
      // The screen must end with the answer the transcript keeps. A turn can
      // stream no text, or end on narration before a tool call: show the
      // final answer whole then.
      const answer = result.result || text;
      if (answer !== text) {
        if (text !== "") onReset();
        onText(answer);
      }
      return { ok: true, text: answer };
    }
    const error = (await stderr).trim() || result?.result || `'${bin}' exited with code ${code}`;
    // claude says "No conversation found with session ID ..." for a session it does not have.
    const stale = text === "" && error.includes("No conversation found");
    return { ok: false, reason: stale ? "stale session" : "other", error: explain(error) };
  };
}

/** claude's error, or what to do about it when remex knows. */
function explain(error: string): string {
  // claude -p answers "Not logged in · Please run /login" in its result.
  if (error.includes("Not logged in")) {
    return "Claude Code is not logged in. Run 'claude' in a terminal, log in with /login, then write here again.";
  }
  return error;
}

/** The lines of a stream of bytes, as they arrive. */
async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      yield buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
  }
  if (buffer.trim() !== "") yield buffer;
}

/** One line of stream-json, or null for a line that is not JSON, such as a blank one. */
function parseEvent(line: string): StreamEvent | null {
  try {
    return JSON.parse(line) as StreamEvent;
  } catch {
    return null;
  }
}
