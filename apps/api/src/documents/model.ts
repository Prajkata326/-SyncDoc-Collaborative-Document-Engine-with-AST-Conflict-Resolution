import { model, Schema } from "mongoose";

const blockSchema = new Schema({
  blockId: { type: String, required: true, maxlength: 80 },
  type: { type: String, required: true, enum: ["heading", "paragraph", "code", "quote"] },
  text: { type: String, default: "", maxlength: 20_000 },
  parentId: { type: String, default: null, maxlength: 80 },
  position: { type: Number, required: true, min: 0, max: 10_000 },
  ancestry: { type: [String], default: [] },
  depth: { type: Number, default: 0, min: 0, max: 8 },
}, { _id: false, versionKey: false });

const documentSchema = new Schema({
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  blocks: { type: [blockSchema], default: [] },
  collaborationState: { type: Buffer, default: null },
  history: { type: [new Schema({
    revision: { type: Number, required: true },
    savedAt: { type: Date, required: true },
    title: { type: String, required: true },
    blocks: { type: [blockSchema], default: [] },
  }, { _id: false })], default: [] },
  revision: { type: Number, default: 0, min: 0 },
}, {
  timestamps: true,
  versionKey: "revision",
  optimisticConcurrency: true,
  strict: "throw",
});

documentSchema.pre("validate", function () {
  const blocks = this.blocks;
  if (blocks.length > 500) this.invalidate("blocks", "A document can contain at most 500 blocks");

  const byId = new Map<string, typeof blocks[number]>();
  const positions = new Set<string>();
  for (const block of blocks) {
    if (byId.has(block.blockId)) this.invalidate("blocks", `Duplicate block ID: ${block.blockId}`);
    byId.set(block.blockId, block);
    if (!Number.isInteger(block.position)) this.invalidate("blocks", "Block positions must be integers");
    const siblingKey = `${block.parentId ?? "root"}:${block.position}`;
    if (positions.has(siblingKey)) this.invalidate("blocks", "Sibling blocks cannot share a position");
    positions.add(siblingKey);
  }

  for (const block of blocks) {
    if (block.parentId && !byId.has(block.parentId)) {
      this.invalidate("blocks", `Block ${block.blockId} references a missing parent`);
      continue;
    }
    const seen = new Set([block.blockId]);
    let parentId = block.parentId;
    let depth = 0;
    while (parentId) {
      if (seen.has(parentId)) {
        this.invalidate("blocks", `Block relationship cycle found at ${block.blockId}`);
        break;
      }
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      depth += 1;
      if (depth > 8) {
        this.invalidate("blocks", "Block nesting cannot exceed 8 levels");
        break;
      }
      parentId = parent.parentId;
    }
  }
});

documentSchema.pre("save", function () {
  const byId = new Map(this.blocks.map((block) => [block.blockId, block]));
  for (const block of this.blocks) {
    const ancestry: string[] = [];
    let parentId = block.parentId;
    while (parentId) {
      ancestry.unshift(parentId);
      parentId = byId.get(parentId)?.parentId ?? null;
    }
    block.ancestry = ancestry;
    block.depth = ancestry.length;
  }
});

export const SyncDocument = model("SyncDocument", documentSchema);

export function rememberVersion(document: InstanceType<typeof SyncDocument>) {
  if (document.history.some((entry) => entry.revision === document.revision)) return;
  document.history.push({
    revision: document.revision,
    savedAt: document.updatedAt ?? new Date(),
    title: document.title,
    blocks: document.blocks.map((block) => ({
      blockId: block.blockId, type: block.type, text: block.text,
      parentId: block.parentId, position: block.position, ancestry: [...block.ancestry], depth: block.depth,
    })),
  });
  if (document.history.length > 20) document.history.splice(0, document.history.length - 20);
}
