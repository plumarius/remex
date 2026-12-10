import { expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { spawnClaude } from "./claude.ts";

// These tests run dev/fakeclaude as the subprocess: the real stream parsing,
// with a fixed answer and no tokens spent.
const FAKE = resolve(import.meta.dir, "../../dev/fakeclaude");

/** One attempt with `bin` (dev/fakeclaude by default), `env` set while it runs. */
async function run(
  env: Record<string, string> = {},
  options: { abortAfterMs?: number; bin?: string; folders?: string[] } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "remex-claude-"));
  const log = join(dir, "args.log");
  Object.assign(process.env, { FAKECLAUDE_DELAY_MS: "5", FAKECLAUDE_LOG: log, ...env });
  const claude = spawnClaude({ bin: options.bin ?? FAKE, cwd: dir, model: "sonnet", systemPrompt: "be a coach", folders: options.folders ?? [] });
  const pieces: string[] = [];
  const controller = new AbortController();
  if (options.abortAfterMs !== undefined) setTimeout(() => controller.abort(), options.abortAfterMs);
  const result = await claude({
    prompt: "[09:10] hello coach",
    sessionId: "11111111-1111-1111-1111-111111111111",
    session: "new",
    onText: (text) => pieces.push(text),
    onReset: () => pieces.push("<reset>"),
    signal: controller.signal,
  });
  for (const key of ["FAKECLAUDE_DELAY_MS", "FAKECLAUDE_LOG", ...Object.keys(env)]) delete process.env[key];
  // Only dev/fakeclaude writes the log.
  const logged = await readFile(log, "utf8").catch(() => "[]");
  const args = JSON.parse(logged.trim().split("\n")[0]!) as string[];
  return { result, pieces, args };
}

test("a turn streams the answer in pieces and returns it whole", async () => {
  const { result, pieces } = await run();
  expect(pieces.length).toBeGreaterThan(3);
  expect(pieces.join("")).toBe("This is the fake coach. You said: [09:10] hello coach");
  expect(result).toEqual({ ok: true, text: "This is the fake coach. You said: [09:10] hello coach" });
});

test("the coach gets file tools only, and no MCP servers or slash commands", async () => {
  const { args } = await run();
  const after = (flag: string) => args[args.indexOf(flag) + 1];
  expect(args).toContain("--restricted");
  expect(after("--tools")).toBe("Read,Glob,Grep,Edit,Write");
  expect(after("--permission-mode")).toBe("acceptEdits");
  expect(after("--permission-prompts")).toBe("none");
  expect(after("--model")).toBe("sonnet");
  expect(after("--session-id")).toBe("11111111-1111-1111-1111-111111111111");
  expect(args).toContain("--strict-mcp-config");
  expect(args).toContain("--disable-slash-commands");
});

test("the coach reads the project folders, cannot change them, and never reads secrets", async () => {
  const { args } = await run({}, { folders: ["/code/honk", "/code/notes", "/code/honk"] });
  const addDirs = args.flatMap((arg, i) => (arg === "--add-dir" ? [args[i + 1]] : []));
  expect(addDirs).toEqual(["/code/honk", "/code/notes"]);
  const start = args.indexOf("--disallowedTools") + 1;
  const denies = args.slice(start, start + 9);
  expect(denies).toEqual([
    "Read(**/.env*)",
    "Read(**/*.pem)",
    "Read(**/*.key)",
    "Read(**/id_rsa*)",
    "Read(**/id_ed25519*)",
    "Read(**/.git/**)",
    "Read(**/node_modules/**)",
    "Edit(//code/honk/**)",
    "Edit(//code/notes/**)",
  ]);
  // The next argument is a flag, so the list of rules ends there.
  expect(args[start + 9]).toStartWith("--");
});

test("a turn that ends on narration shows the final answer instead", async () => {
  const { result, pieces } = await run({ FAKECLAUDE_NARRATE: "1" });
  expect(pieces).toEqual(["I'll save it.", "<reset>", "Saved."]);
  expect(result).toEqual({ ok: true, text: "Saved." });
});

test("a program that cannot run for another reason says why", async () => {
  const notExecutable = join(await mkdtemp(join(tmpdir(), "remex-claude-")), "claude");
  await Bun.write(notExecutable, "#!/bin/sh\n");
  const { result } = await run({}, { bin: notExecutable });
  expect(result.ok === false && result.error).toStartWith(`cannot run '${notExecutable}': `);
  expect(result.ok === false && result.error).not.toContain("installed");
});

test("a failure before any text says so, with claude's own message", async () => {
  const { result } = await run({ FAKECLAUDE_FAIL: "1" });
  expect(result).toEqual({ ok: false, reason: "stale session", error: "No conversation found with session ID" });
});

test("a failure midway keeps the text that arrived", async () => {
  const { result, pieces } = await run({ FAKECLAUDE_FAIL: "midway" });
  expect(result).toEqual({ ok: false, reason: "other", error: "API Error: overloaded" });
  expect(pieces.length).toBeGreaterThan(0);
});

test("aborting stops the process", async () => {
  // The whole answer takes about 2 seconds at this delay.
  const started = Date.now();
  const { result } = await run({ FAKECLAUDE_DELAY_MS: "200" }, { abortAfterMs: 100 });
  expect(result.ok).toBe(false);
  expect(Date.now() - started).toBeLessThan(1000);
});

test("claude that is not logged in says what to do", async () => {
  const { result } = await run({ FAKECLAUDE_FAIL: "login" });
  expect(result).toEqual({
    ok: false,
    reason: "other",
    error: "Claude Code is not logged in. Run 'claude' in a terminal, log in with /login, then write here again.",
  });
});

test("a relative program path is found from where remex started, not from REMEX_DIR", async () => {
  const { result } = await run({}, { bin: relative(process.cwd(), FAKE) });
  expect(result.ok).toBe(true);
});

test("a program that does not exist is a failed turn, not a crash", async () => {
  const { result } = await run({}, { bin: "/no/such/claude" });
  expect(result).toEqual({
    ok: false,
    reason: "other",
    error: "cannot run '/no/such/claude'. Is Claude Code installed? Install it, or set REMEX_CLAUDE_BIN to its path.",
  });
});
