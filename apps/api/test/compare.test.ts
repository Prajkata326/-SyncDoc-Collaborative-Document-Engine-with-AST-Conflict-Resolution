import assert from "node:assert/strict";
import test from "node:test";
import { compareBlocks, textDifference } from "../../web/src/compare.js";

test("comparison identifies added, removed, moved and unchanged blocks", () => {
  const a = { blockId: "a", type: "paragraph", text: "A", parentId: null, position: 0 };
  const b = { ...a, blockId: "b" };
  const c = { ...a, blockId: "c" };
  const d = { ...a, blockId: "d" };
  const rows = compareBlocks([a, b, c], [a, { ...b, position: 1 }, d]);
  assert.deepEqual(rows.map((row) => [row.id, row.change]), [
    ["a", "unchanged"], ["b", "changed"], ["d", "added"], ["c", "removed"],
  ]);
});

test("text differences preserve common edges", () => {
  assert.deepEqual(textDifference("Hello old world", "Hello new world"), {
    prefix: "Hello ", removed: "old", added: "new", suffix: " world",
  });
  assert.deepEqual(textDifference("same", "same"), { prefix: "same", removed: "", added: "", suffix: "" });
});
