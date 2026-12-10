import { expect, test } from "bun:test";
import { shownLine, step } from "./history.ts";

const history = ["first", "second", "third"];

test("older steps go from the newest line back to the oldest, and stop there", () => {
  const one = step(history, null, "", "older")!;
  expect(one.text).toBe("third");
  const two = step(history, one.spot, one.text, "older")!;
  expect(two.text).toBe("second");
  const three = step(history, two.spot, two.text, "older")!;
  expect(three.text).toBe("first");
  expect(step(history, three.spot, three.text, "older")).toBeNull();
});

test("newer steps after the newest line bring back what was being typed", () => {
  const back = step(history, null, "half a tho", "older")!;
  expect(back.text).toBe("third");
  const forward = step(history, back.spot, back.text, "newer")!;
  expect(forward).toEqual({ spot: null, text: "half a tho" });
  expect(step(history, forward.spot, forward.text, "newer")).toBeNull();
});

test("an empty history has nowhere to go", () => {
  expect(step([], null, "", "older")).toBeNull();
  expect(step([], null, "", "newer")).toBeNull();
});

test("the line shown is the one at the spot, and none outside the history", () => {
  const one = step(history, null, "", "older")!;
  expect(shownLine(history, one.spot)).toBe("third");
  expect(shownLine(history, null)).toBeNull();
});
