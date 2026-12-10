// `bun run build` runs this file to build a binary for this machine into
// dist/remex. The flags and their reasons are the same as honk's build.
import { $ } from "bun";

const buildFlags = [
  "--compile",
  // --production minifies and sets NODE_ENV, which picks React's production
  // build. The development one is slower, and its debug data for each element
  // grows the memory without end. --compile alone leaves NODE_ENV unset.
  "--production",
  // Do not read a .env or a bunfig.toml from the folder where remex starts. A
  // bunfig.toml there could preload code into remex.
  "--no-compile-autoload-dotenv",
  "--no-compile-autoload-bunfig",
  // --bytecode compiles the code ahead of time, so remex starts faster. It
  // needs --format=esm, because index.tsx uses a top-level await.
  "--bytecode",
  "--format=esm",
];

/**
 * On Linux, the --define that fixes OpenTUI's libc to this machine's. OpenTUI's
 * loader imports its musl package when OPENTUI_LIBC is "musl" at run time, and
 * the glibc one otherwise. bun install puts only this machine's package in
 * node_modules, so the bundler could not resolve the other import. With the
 * value fixed, it drops that branch.
 */
function libcFlags(): string[] {
  if (process.platform !== "linux") return [];
  // Only glibc fills in glibcVersionRuntime, as in Node.
  const report = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  const libc = report.header.glibcVersionRuntime ? "glibc" : "musl";
  return ["--define", `process.env.OPENTUI_LIBC=${JSON.stringify(libc)}`];
}

await $`bun build src/index.tsx ${buildFlags} ${libcFlags()} --outfile dist/remex`;
