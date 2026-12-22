import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { WebSocket, WebSocketServer } from "ws";
import * as Y from "yjs";
import { SyncDocument, rememberVersion } from "../documents/model.js";
import { changeContent, initializeContent, readContent, type BlockType } from "./structure.js";

type Presence = { id: string; name: string; blockId: string | null; anchor: string | null; head: string | null };
type Room = {
  id: string;
  doc: Y.Doc;
  clients: Map<WebSocket, Presence>;
  revision: number;
  version: number;
  savedVersion: number;
  nextEditor: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  queue: Promise<void>;
};

const rooms = new Map<string, Promise<Room>>();
const deleting = new Set<string>();
const acknowledgments = new WeakMap<WebSocket, number>();

function send(socket: WebSocket, message: unknown) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function broadcast(room: Room, message: unknown, except?: WebSocket) {
  for (const socket of room.clients.keys()) if (socket !== except) send(socket, message);
}

function publishPresence(room: Room) {
  broadcast(room, { type: "presence", editors: [...room.clients.values()] });
}

function sendSaved(room: Room, socket: WebSocket) {
  send(socket, { type: "saved", revision: room.revision, acknowledged: acknowledgments.get(socket) ?? 0 });
}

function persist(room: Room): Promise<void> {
  const operation = room.queue.catch(() => undefined).then(async () => {
    if (deleting.has(room.id)) return;
    if (room.savedVersion === room.version) return;
    const version = room.version;
    const content = readContent(room.doc);
    const state = Buffer.from(Y.encodeStateAsUpdate(room.doc));
    const document = await SyncDocument.findById(room.id);
    if (!document) throw new Error("Document no longer exists");
    rememberVersion(document);
    document.title = content.title;
    document.blocks.splice(0, document.blocks.length, ...content.blocks);
    document.collaborationState = state;
    await document.save();
    room.revision = document.revision;
    room.savedVersion = version;
    if (room.version === version) for (const socket of room.clients.keys()) sendSaved(room, socket);
  });
  room.queue = operation;
  return operation;
}

function scheduleSave(room: Room) {
  if (deleting.has(room.id)) return;
  if (room.timer) clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    room.timer = undefined;
    void persist(room).catch(() => broadcast(room, { type: "error", message: "Changes could not be saved. Check the document title and structure." }));
  }, 500);
}

async function loadRoom(id: string): Promise<Room> {
  const document = await SyncDocument.findById(id);
  if (!document) throw new Error("Document not found");
  const doc = new Y.Doc();
  if (document.collaborationState) {
    Y.applyUpdate(doc, document.collaborationState);
  } else {
    initializeContent(doc, {
      title: document.title,
      blocks: document.blocks.map((block) => ({
        blockId: block.blockId, type: block.type as BlockType, text: block.text,
        parentId: block.parentId ?? null, position: block.position, ancestry: block.ancestry, depth: block.depth,
      })),
    });
    document.collaborationState = Buffer.from(Y.encodeStateAsUpdate(doc));
    await document.save();
  }
  const room: Room = {
    id, doc, clients: new Map(), revision: document.revision, version: 0,
    savedVersion: 0, nextEditor: 1, timer: undefined, queue: Promise.resolve(),
  };
  doc.on("update", (update: Uint8Array, origin: unknown) => {
    room.version++;
    const sender = origin instanceof WebSocket ? origin : undefined;
    broadcast(room, { type: "update", update: Buffer.from(update).toString("base64") }, sender);
    broadcast(room, { type: "pending" });
    scheduleSave(room);
  });
  return room;
}

function getRoom(id: string) {
  let room = rooms.get(id);
  if (!room) {
    room = loadRoom(id).catch((error: unknown) => {
      rooms.delete(id);
      throw error;
    });
    rooms.set(id, room);
  }
  return room;
}

export async function restoreCollaborativeVersion(id: string, revision: number): Promise<boolean> {
  if (deleting.has(id)) return false;
  const document = await SyncDocument.findById(id);
  const version = document?.history.find((entry) => entry.revision === revision);
  if (!version) return false;
  const room = await getRoom(id);
  const after = {
    title: version.title,
    blocks: version.blocks.map((block) => ({
      blockId: block.blockId, type: block.type as BlockType, text: block.text,
      parentId: block.parentId ?? null, position: block.position,
      ancestry: [...block.ancestry], depth: block.depth,
    })),
  };
  changeContent(room.doc, readContent(room.doc), after);
  await persist(room);
  return true;
}

async function join(socket: WebSocket, id: string) {
  try {
    if (deleting.has(id)) throw new Error("Document is being deleted");
    const room = await getRoom(id);
    if (deleting.has(id)) throw new Error("Document is being deleted");
    if (socket.readyState !== WebSocket.OPEN) return;
    const presence: Presence = { id: randomUUID(), name: `Editor ${room.nextEditor++}`, blockId: null, anchor: null, head: null };
    room.clients.set(socket, presence);
    socket.on("message", (data) => {
      if (deleting.has(id)) return;
      try {
        const message = JSON.parse(data.toString()) as {
          type?: string; update?: string; sequence?: number; blockId?: string | null; anchor?: string | null; head?: string | null;
        };
        if (message.type === "update" && typeof message.update === "string") {
          Y.applyUpdate(room.doc, Buffer.from(message.update, "base64"), socket);
          if (typeof message.sequence === "number") acknowledgments.set(socket, message.sequence);
        } else if (message.type === "presence" && (message.blockId === null || typeof message.blockId === "string")) {
          presence.blockId = message.blockId;
          presence.anchor = typeof message.anchor === "string" ? message.anchor : null;
          presence.head = typeof message.head === "string" ? message.head : null;
          publishPresence(room);
        } else if (message.type === "save") {
          if (room.timer) clearTimeout(room.timer);
          const flush = async () => {
            do { await persist(room); } while (!deleting.has(id) && room.savedVersion !== room.version);
            if (!deleting.has(id)) sendSaved(room, socket);
          };
          void flush()
            .catch(() => send(socket, { type: "error", message: "Changes could not be saved." }));
        }
      } catch {
        send(socket, { type: "error", message: "The collaboration update could not be read." });
      }
    });
    socket.on("close", () => {
      room.clients.delete(socket);
      publishPresence(room);
    });
    socket.on("error", () => socket.close());
    send(socket, { type: "sync", update: Buffer.from(Y.encodeStateAsUpdate(room.doc)).toString("base64"), editorId: presence.id, revision: room.revision });
    publishPresence(room);
  } catch {
    send(socket, { type: "error", message: "The document could not be opened for collaboration." });
    socket.close();
  }
}

export async function deleteCollaborativeDocument(id: string): Promise<boolean> {
  id = id.toLowerCase();
  if (deleting.has(id)) throw new Error("Document is already being deleted");
  deleting.add(id);
  let room: Room | undefined;
  try {
    room = await rooms.get(id)?.catch(() => undefined);
    if (room) {
      if (room.timer) clearTimeout(room.timer);
      await room.queue.catch(() => undefined);
    }
    const result = await SyncDocument.deleteOne({ _id: id });
    if (room) {
      broadcast(room, { type: "deleted" });
      for (const socket of room.clients.keys()) {
        socket.removeAllListeners("message");
        socket.close();
      }
      room.doc.destroy();
    }
    rooms.delete(id);
    return result.deletedCount > 0;
  } catch (error) {
    if (room && room.savedVersion !== room.version) {
      deleting.delete(id);
      scheduleSave(room);
    }
    throw error;
  } finally {
    deleting.delete(id);
  }
}

export function attachCollaboration(server: Server) {
  const sockets = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const match = /^\/collaboration\/([^/]+)$/.exec(path);
    const id = match?.[1];
    if (!id || !mongoose.isValidObjectId(id)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => { void join(client, id.toLowerCase()); });
  });
  return {
    async close() {
      for (const client of sockets.clients) client.terminate();
      sockets.close();
      const loaded = await Promise.allSettled(rooms.values());
      await Promise.allSettled(loaded.flatMap((result) => {
        if (result.status !== "fulfilled") return [];
        const room = result.value;
        if (room.timer) clearTimeout(room.timer);
        return [persist(room).finally(() => room.doc.destroy())];
      }));
    },
  };
}
