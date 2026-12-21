import assert from "node:assert/strict";
import test from "node:test";
import { ancestorIds, parentIds, visibleBlocks } from "../../web/src/outline.js";

const blocks = [
  { blockId: "a", parentId: null },
  { blockId: "b", parentId: "a" },
  { blockId: "c", parentId: "b" },
  { blockId: "d", parentId: null },
];

test("folding hides descendants and preserves unrelated blocks", () => {
  assert.deepEqual(visibleBlocks(blocks, new Set(["a"])).map((b) => b.blockId), ["a", "d"]);
  assert.deepEqual(visibleBlocks(blocks, new Set(["b"])).map((b) => b.blockId), ["a", "b", "d"]);
  assert.deepEqual(ancestorIds(blocks, "c"), ["b", "a"]);
  assert.deepEqual([...parentIds(blocks)], ["a", "b"]);
});

test("ancestor traversal stops at missing parents and cycles", () => {
  const cyclic = [{ blockId: "a", parentId: "b" }, { blockId: "b", parentId: "a" }];
  assert.deepEqual(ancestorIds(cyclic, "a"), ["b"]);
  assert.deepEqual(ancestorIds([{ blockId: "x", parentId: "missing" }], "x"), []);
});
