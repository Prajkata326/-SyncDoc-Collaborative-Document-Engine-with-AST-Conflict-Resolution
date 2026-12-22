import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { SyncDocument, rememberVersion } from "./model.js";
import { renderDocumentHtml } from "./transform.js";
import { renderDocumentPdf } from "./pdf.js";
import { deleteCollaborativeDocument, restoreCollaborativeVersion } from "../collaboration/server.js";

const blockInput = z.object({
  blockId: z.string().min(1).max(80),
  type: z.enum(["heading", "paragraph", "code", "quote"]),
  text: z.string().max(20_000),
  parentId: z.string().min(1).max(80).nullable(),
  position: z.number().int().min(0).max(10_000),
}).strict();

const documentInput = z.object({
  title: z.string().trim().min(1).max(160),
  blocks: z.array(blockInput).max(500),
}).strict();

const saveInput = documentInput.extend({ revision: z.number().int().nonnegative() }).strict();

const serializeDocument = (document: InstanceType<typeof SyncDocument>) => ({
  id: document.id,
  title: document.title,
  blocks: document.blocks.map((block) => ({
    blockId: block.blockId,
    type: block.type,
    text: block.text,
    parentId: block.parentId,
    position: block.position,
    ancestry: block.ancestry,
    depth: block.depth,
  })),
  revision: document.revision,
  createdAt: document.createdAt,
  updatedAt: document.updatedAt,
});

export const documentRouter = Router();

documentRouter.get("/", async (_req, res, next) => {
  try {
    const documents = await SyncDocument.find({}, { title: 1, revision: 1, updatedAt: 1 })
      .sort({ updatedAt: -1, _id: -1 }).limit(100).lean();
    return res.json({ documents: documents.map((document) => ({
      id: String(document._id), title: document.title, revision: document.revision, updatedAt: document.updatedAt,
    })) });
  } catch (error) { return next(error); }
});

documentRouter.post("/", async (req, res, next) => {
  const parsed = documentInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid document", details: parsed.error.flatten() });
  try {
    const document = new SyncDocument(parsed.data);
    await document.save();
    return res.status(201).json({ document: serializeDocument(document) });
  } catch (error) { return next(error); }
});

documentRouter.get("/:id", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid document ID" });
  try {
    const document = await SyncDocument.findById(req.params.id);
    if (!document) return res.status(404).json({ error: "Document not found" });
    return res.json({ document: serializeDocument(document) });
  } catch (error) { return next(error); }
});

documentRouter.get("/:id/history", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid document ID" });
  try {
    const document = await SyncDocument.findById(req.params.id);
    if (!document) return res.status(404).json({ error: "Document not found" });
    return res.json({ versions: [
      { revision: document.revision, savedAt: document.updatedAt, title: document.title, blocks: document.blocks, current: true },
      ...[...document.history].reverse().filter((entry) => entry.revision !== document.revision).map((entry) => ({
        revision: entry.revision, savedAt: entry.savedAt, title: entry.title, blocks: entry.blocks, current: false,
      })),
    ] });
  } catch (error) { return next(error); }
});

documentRouter.post("/:id/history/:revision/restore", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id) || !/^\d+$/.test(req.params.revision)) {
    return res.status(400).json({ error: "Invalid document or revision" });
  }
  try {
    if (!await restoreCollaborativeVersion(req.params.id.toLowerCase(), Number(req.params.revision))) {
      return res.status(404).json({ error: "Saved version not found" });
    }
    return res.json({ restored: true });
  } catch (error) { return next(error); }
});

documentRouter.delete("/:id", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid document ID" });
  try {
    if (!await deleteCollaborativeDocument(req.params.id)) return res.status(404).json({ error: "Document not found" });
    return res.status(204).end();
  } catch (error) { return next(error); }
});

documentRouter.get("/:id/export", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid document ID" });
  try {
    const document = await SyncDocument.findById(req.params.id);
    if (!document) return res.status(404).json({ error: "Document not found" });
    const html = renderDocumentHtml(document.title, document.blocks.map((block) => ({
      blockId: block.blockId, type: block.type, text: block.text,
      parentId: block.parentId ?? null, position: block.position,
    })), document._id);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="syncdoc-${document.id}.html"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(html);
  } catch (error) { return next(error); }
});

documentRouter.get("/:id/export.pdf", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid document ID" });
  try {
    const document = await SyncDocument.findById(req.params.id);
    if (!document) return res.status(404).json({ error: "Document not found" });
    const pdf = renderDocumentPdf(document.title, document.blocks.map((block) => ({
      blockId: block.blockId, type: block.type, text: block.text, parentId: block.parentId ?? null,
      position: block.position, ancestry: block.ancestry, depth: block.depth,
    })));
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="syncdoc-${document.id}.pdf"`);
    pdf.on("error", (error) => {
      if (res.headersSent) res.destroy(error);
      else next(error);
    });
    pdf.pipe(res);
  } catch (error) { return next(error); }
});

documentRouter.put("/:id", async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid document ID" });
  const parsed = saveInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid document update", details: parsed.error.flatten() });
  try {
    const document = await SyncDocument.findById(req.params.id);
    if (!document) return res.status(404).json({ error: "Document not found" });
    if (document.collaborationState) {
      return res.status(409).json({ error: "This document is managed by live collaboration. Reopen it in the editor." });
    }
    if (document.revision !== parsed.data.revision) {
      return res.status(409).json({ error: "This document changed since you opened it. Reload before saving." });
    }
    rememberVersion(document);
    document.title = parsed.data.title;
    document.blocks.splice(
      0,
      document.blocks.length,
      ...parsed.data.blocks.map((block) => ({ ...block, ancestry: [], depth: 0 })),
    );
    await document.save();
    return res.json({ document: serializeDocument(document) });
  } catch (error) {
    if (error instanceof mongoose.Error.VersionError) {
      return res.status(409).json({ error: "Another save reached this document first. Reload before saving." });
    }
    return next(error);
  }
});
