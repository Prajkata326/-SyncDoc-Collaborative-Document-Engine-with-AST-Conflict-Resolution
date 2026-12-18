import * as Y from "yjs";

export type BlockType = "heading" | "paragraph" | "code" | "quote";
export type Block = {
  blockId: string;
  type: BlockType;
  text: string;
  parentId: string | null;
  position: number;
  ancestry: string[];
  depth: number;
};
export type DocumentContent = { title: string; blocks: Block[] };

const blockTypes: readonly string[] = ["heading", "paragraph", "code", "quote"];

function blockMap(block: Block): Y.Map<unknown> {
  const node = new Y.Map<unknown>();
  node.set("type", block.type);
  node.set("parentId", block.parentId);
  node.set("position", block.position);
  node.set("text", new Y.Text(block.text));
  return node;
}

function replaceText(text: Y.Text, value: string) {
  const previous = text.toString();
  let start = 0;
  while (start < previous.length && start < value.length && previous[start] === value[start]) start++;
  let end = 0;
  while (end < previous.length - start && end < value.length - start &&
    previous[previous.length - 1 - end] === value[value.length - 1 - end]) end++;
  if (previous.length - start - end) text.delete(start, previous.length - start - end);
  const inserted = value.slice(start, value.length - end);
  if (inserted) text.insert(start, inserted);
}

export function initializeContent(doc: Y.Doc, content: DocumentContent) {
  doc.transact(() => {
    doc.getText("title").insert(0, content.title);
    const nodes = doc.getMap<Y.Map<unknown>>("blocks");
    for (const block of content.blocks) nodes.set(block.blockId, blockMap(block));
  });
}

export function readContent(doc: Y.Doc): DocumentContent {
  const nodes = doc.getMap<Y.Map<unknown>>("blocks");
  const raw = new Map<string, Block>();
  nodes.forEach((node, blockId) => {
    if (!(node instanceof Y.Map)) return;
    const type = node.get("type");
    const text = node.get("text");
    const parent = node.get("parentId");
    const position = node.get("position");
    if (typeof type !== "string" || !blockTypes.includes(type) || !(text instanceof Y.Text)) return;
    raw.set(blockId, {
      blockId, type: type as BlockType, text: text.toString(),
      parentId: typeof parent === "string" ? parent : null,
      position: typeof position === "number" && Number.isInteger(position) && position >= 0 ? position : 0,
      ancestry: [], depth: 0,
    });
  });

  // Concurrent moves can create a cycle or leave a parent deleted. Project those
  // blocks at the root so every replica displays the same valid tree.
  const moveToRoot = new Set<string>();
  for (const block of raw.values()) {
    const seen = new Set([block.blockId]);
    let parent = block.parentId;
    let depth = 0;
    while (parent) {
      const ancestor = raw.get(parent);
      if (!ancestor || seen.has(parent) || ++depth > 8) {
        moveToRoot.add(block.blockId);
        break;
      }
      seen.add(parent);
      parent = ancestor.parentId;
    }
  }
  for (const id of moveToRoot) raw.get(id)!.parentId = null;
  const children = new Map<string | null, Block[]>();
  for (const block of raw.values()) {
    const siblings = children.get(block.parentId) ?? [];
    siblings.push(block);
    children.set(block.parentId, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => a.position - b.position || (a.blockId < b.blockId ? -1 : a.blockId > b.blockId ? 1 : 0));
  }
  const blocks: Block[] = [];
  const visit = (parent: string | null, ancestry: string[]) => {
    (children.get(parent) ?? []).forEach((block, position) => {
      blocks.push({ ...block, position, ancestry, depth: ancestry.length });
      visit(block.blockId, [...ancestry, block.blockId]);
    });
  };
  visit(null, []);
  return { title: doc.getText("title").toString(), blocks };
}

export function changeContent(doc: Y.Doc, before: DocumentContent, after: DocumentContent) {
  doc.transact(() => {
    if (before.title !== after.title) replaceText(doc.getText("title"), after.title);
    const nodes = doc.getMap<Y.Map<unknown>>("blocks");
    const previous = new Map(before.blocks.map((block) => [block.blockId, block]));
    const remaining = new Set(after.blocks.map((block) => block.blockId));
    for (const id of previous.keys()) if (!remaining.has(id)) nodes.delete(id);
    for (const block of after.blocks) {
      const old = previous.get(block.blockId);
      const node = nodes.get(block.blockId);
      if (!old || !node) {
        if (!old) nodes.set(block.blockId, blockMap(block));
        continue;
      }
      if (old.type !== block.type) node.set("type", block.type);
      if (old.parentId !== block.parentId || old.position !== block.position) {
        node.set("parentId", block.parentId);
        node.set("position", block.position);
      }
      const text = node.get("text");
      if (old.text !== block.text && text instanceof Y.Text) replaceText(text, block.text);
    }
  });
}
