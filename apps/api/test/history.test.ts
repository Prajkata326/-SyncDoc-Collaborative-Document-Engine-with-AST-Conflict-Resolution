import assert from "node:assert/strict";
import test from "node:test";
import { SyncDocument, rememberVersion } from "../src/documents/model.js";

test("saved versions copy content and retain the latest 20 revisions", () => {
  const document = new SyncDocument({
    title: "Original",
    blocks: [{ blockId: "a", type: "paragraph", text: "Before", parentId: null, position: 0 }],
  });
  rememberVersion(document);
  document.blocks[0].text = "After";
  rememberVersion(document);
  assert.equal(document.history.length, 1);
  assert.equal(document.history[0].blocks[0].text, "Before");
  for (let revision = 1; revision <= 21; revision++) {
    document.revision = revision;
    rememberVersion(document);
  }
  assert.equal(document.history.length, 20);
  assert.equal(document.history[0].revision, 2);
});
