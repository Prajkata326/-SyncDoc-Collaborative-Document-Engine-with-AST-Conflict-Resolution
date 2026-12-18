import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import { changeContent, initializeContent, readContent, type Block } from "../src/collaboration/structure.js";
import { renderDocumentPdf } from "../src/documents/pdf.js";

const block = (blockId: string, text: string, position: number): Block => ({
  blockId, text, position, type: "paragraph", parentId: null, ancestry: [], depth: 0,
});

function replicas() {
  const source = new Y.Doc();
  initializeContent(source, { title: "Spec", blocks: [block("a", "Hello", 0), block("b", "World", 1)] });
  const left = new Y.Doc();
  const right = new Y.Doc();
  const state = Y.encodeStateAsUpdate(source);
  Y.applyUpdate(left, state);
  Y.applyUpdate(right, state);
  source.destroy();
  return { left, right };
}

test("concurrent text edits and block additions converge", () => {
  const { left, right } = replicas();
  const a = readContent(left);
  const b = readContent(right);
  changeContent(left, a, { ...a, blocks: [{ ...a.blocks[0]!, text: "Hello left" }, a.blocks[1]!, block("c", "New C", 2)] });
  changeContent(right, b, { ...b, blocks: [{ ...b.blocks[0]!, text: "Hello right" }, b.blocks[1]!, block("d", "New D", 2)] });
  const leftState = Y.encodeStateAsUpdate(left);
  const rightState = Y.encodeStateAsUpdate(right);
  Y.applyUpdate(left, rightState);
  Y.applyUpdate(right, leftState);
  const merged = readContent(left);
  assert.deepEqual(merged, readContent(right));
  assert.match(merged.blocks.find((item) => item.blockId === "a")!.text, /left/);
  assert.match(merged.blocks.find((item) => item.blockId === "a")!.text, /right/);
  assert.deepEqual(new Set(merged.blocks.map((item) => item.blockId)), new Set(["a", "b", "c", "d"]));
  left.destroy();
  right.destroy();
});

test("concurrent moves produce a valid, consistent tree", () => {
  const { left, right } = replicas();
  const a = readContent(left);
  const b = readContent(right);
  changeContent(left, a, { ...a, blocks: [a.blocks[0]!, { ...a.blocks[1]!, parentId: "a" }] });
  changeContent(right, b, { ...b, blocks: [{ ...b.blocks[0]!, parentId: "b" }, b.blocks[1]!] });
  const leftState = Y.encodeStateAsUpdate(left);
  const rightState = Y.encodeStateAsUpdate(right);
  Y.applyUpdate(left, rightState);
  Y.applyUpdate(right, leftState);
  const merged = readContent(left);
  assert.deepEqual(merged, readContent(right));
  assert.equal(merged.blocks.length, 2);
  assert.ok(merged.blocks.every((item) => item.depth <= 1));
  left.destroy();
  right.destroy();
});

test("PDF export produces a paginated document", async () => {
  const blocks = Array.from({ length: 100 }, (_, index) => block(`block-${index}`, `Paragraph ${index}. ${"Text ".repeat(40)}`, index));
  const pdf = renderDocumentPdf("Specification", blocks);
  const chunks: Buffer[] = [];
  for await (const chunk of pdf) chunks.push(Buffer.from(chunk as Uint8Array));
  const output = Buffer.concat(chunks);
  assert.equal(output.subarray(0, 5).toString(), "%PDF-");
  assert.ok((output.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length > 1);
});
