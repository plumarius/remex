import { expect, test } from "bun:test";
import { greet } from "./index.ts";

test("greet names the person", () => {
  expect(greet("ada")).toBe("hello, ada");
});
