# Design rules

Rules for the shape of the code: where a fact lives, what a type allows, and
what a function signature promises. Read them before you change a type, a
function signature, or the code that owns a fact. A reviewer checks a change
against each rule.

A rule can be broken when following it costs more than it saves. Say why in the
pull request.

## A rule every reader must remember belongs in the type

If a value is valid only because every reader remembers to check something,
move that fact into the type. One reader will forget.

You are about to add such a rule when you write one of these:

- **A comment that narrows a field:** "only set when X", "never empty here",
  "must be set before Y". Give the field only to the case that has it, with a
  discriminated union:

  ```ts
  // no: every reader must remember that socket exists only when connected
  type Conn = { state: "connected" | "closed"; socket?: Socket };

  // yes
  type Conn = { state: "connected"; socket: Socket } | { state: "closed" };
  ```

- **Two fields that must agree,** such as a flag and the value it guards, or a
  kind and fields that only some kinds use. Make one union.

- **A string or number whose meaning lives in its name,** so two of them can be
  swapped. Give it a branded type:

  ```ts
  type UserId = string & { readonly __brand: "UserId" };
  type TeamId = string & { readonly __brand: "TeamId" };

  addMember(team, user); // swapping the two arguments no longer compiles
  ```

- **An optional field (`?`) for something that is always there.** Make it
  required.

- **A `default:` in a switch over a union.** Name every case, and end with a
  check, so a case added later fails the typecheck instead of falling into
  `default:`:

  ```ts
  switch (msg.kind) {
    case "join":
      return onJoin(msg);
    case "part":
      return onPart(msg);
    default:
      return msg satisfies never;
  }
  ```

Prefer, in this order:

1. A type that cannot hold the bad state.
2. One check at the one place that builds the value.
3. A check in a reader, only in the code that owns the fact.

## Fix where the wrong fact is produced

Trace a wrong result back to the code that made it, and fix it there. If each
reader of a value would need the same check, the fix belongs in the code that
builds the value.

```ts
// no: every caller of parseConfig trims the name again
const name = parseConfig(text).name.trim();

// yes: parseConfig trims the name once, and callers use it as it is
```

## Decide a fact once

Each fact has one owner: one function that decides it. It stores the result
once, as a typed value. Other code reads that value and never decides it again
from names, spellings, or the shape of the data.

A rule needed in several places is one function or one table, and every place
calls it. Two copies that agree today drift apart when one of them changes.

```ts
// no: two places decide what counts as a channel name
if (target.startsWith("#")) ...
if (/^[#&]/.test(name)) ...

// yes: one owner, called by both
if (isChannelName(target)) ...
```

## No failure is silent

- A `catch` reports the error, handles it fully, or throws it again. It never
  leaves the error unseen:

  ```ts
  try { await save(file); } catch {}                    // no
  try { await save(file); } catch (err) { log.warn(`could not save ${file}: ${err}`); }   // yes
  ```

- A value or case the code does not know is an error, never one it skips. The
  `satisfies never` check above is one way to make that a typecheck error.
- A result says whether the call worked. A caller never finds a failure by
  comparing a counter or a list before and after the call.
- Every promise is awaited, returned, or handed to code that reports its
  failure. A promise nobody awaits loses its error.

## A result never depends on an order nobody chose

What the code prints, saves, or decides does not depend on an order that no
rule fixes: the order of `readdir`, the order in which parallel work finishes,
or the order of keys in an object built from outside data. Sort before output
when the order comes from one of those.

```ts
const files = await readdir(dir);           // no: the file system's order
const files = (await readdir(dir)).sort();  // yes
```

`Map` and `Set` keep insertion order, so they are stable when the inserts are.

## Function and class interfaces

A call should be readable without opening the declaration, and a wrong call
should not compile.

- **A boolean parameter does not choose what a function does.** Use an options
  object with a named value, or two functions. A boolean that is only stored as
  data is fine.

  ```ts
  render(line, true);               // no
  render(line, { wrap: "soft" });   // yes
  ```

- **Parameters that can be swapped become one object.** Two neighboring
  parameters of the same type, or four or more parameters of any type, become
  one object parameter with named fields.

  ```ts
  wrongArity(2, 3);                        // no: which one is expected?
  wrongArity({ expected: 2, got: 3 });     // yes
  ```

- **An object works as soon as it exists.** No `init()` or setter that must run
  first. When setup is async or can fail, use a static function that returns
  the finished object:

  ```ts
  const db = new Db(path); await db.init();   // no
  const db = await Db.open(path);             // yes
  ```

- **Two or more outputs are a named object,** not a tuple. Return outputs; do
  not write them into a parameter, except a parameter whose job is to collect,
  such as a list a walk fills.

- **A class holds state or keeps a rule.** Otherwise write functions in a
  module. A class with only static methods, or one that is built, called once
  and dropped, is a function.

- **Fields tied by a rule are not public.** A comment such as "set when X" names
  a rule between fields. Keep those fields private behind methods that keep the
  rule, or make the type a union. A getter that only returns a field, with no
  rule to keep, is a plain public field.

- **The public surface is what callers use.** An export that no other file uses
  is not exported, and code that nothing calls is deleted.

- **Decide in pure functions; do I/O at the edge.** Code that decides takes
  values and returns a value, such as a plan. Separate code carries the plan out
  with the network and the file system, so the decision is tested without them.

## Revisit decisions when the evidence changes

An ADR records a decision made with the evidence of its time. Check its claims
against the code before you rely on them. When its reason no longer holds,
propose a new ADR that replaces it. Do not hide the disagreement in a code
comment.

## For command-line tools

Skip this section when the project has no command-line interface.

- **A command's result goes to stdout; everything else goes to stderr.**
  Progress, confirmations such as "added 3 files", warnings, and errors are
  status lines on stderr. So `tool list > out.txt` holds only the list.
- **Into a pipe, print no progress lines and only ASCII.**
- **Error messages speak with one voice:**
  - Lowercase first word, no period at the end: `cannot read 'config.json'`.
  - Quote names and code with `'single quotes'`.
  - Say what the user did, not what the program failed to do:
    `expected a number after '--port'`, not `failed to parse port`.
  - Report a problem once. Code that already reported an error returns
    without adding its own message.
  - Before you add a message, search for a similar one and match its wording.
