import assert from "node:assert/strict";
import test from "node:test";
import { filterDocuments, findDocumentMatches } from "../../web/src/search.js";

test("find searches titles and blocks in order with literal punctuation", () => {
  const matches = findDocumentMatches("Plan [A]", [
    { blockId: "one", text: "[a] then [A]" },
    { blockId: "two", text: "other" },
  ], "[a]");
  assert.deepEqual(matches, [
    { blockId: "__title__", start: 5, end: 8 },
    { blockId: "one", start: 0, end: 3 },
    { blockId: "one", start: 9, end: 12 },
  ]);
});

test("find limits results and document filtering ignores case and surrounding spaces", () => {
  assert.equal(findDocumentMatches("aaa", [], "a", 2).length, 2);
  assert.deepEqual(findDocumentMatches("abc", [], ""), []);
  assert.deepEqual(filterDocuments([{ title: "Project Plan" }, { title: "Notes" }], " plan "), [{ title: "Project Plan" }]);
});
