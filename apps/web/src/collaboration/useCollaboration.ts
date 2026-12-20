import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { changeContent, readContent, type DocumentContent } from "./structure";

export type EditorPresence = { id: string; name: string; blockId: string | null; anchor: string | null; head: string | null };
type Status = "connecting" | "live" | "offline";
type Callbacks = {
  onContent: (id: string, content: DocumentContent, pending: boolean, revision?: number) => void;
  onSaved: (id: string, revision: number) => void;
  onDeleted: (id: string) => void;
  onError: (message: string) => void;
};
type Message = {
  type: string;
  update?: string;
  editorId?: string;
  revision?: number;
  acknowledged?: number;
  editors?: EditorPresence[];
  message?: string;
};

function decodeUpdate(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function encodeUpdate(update: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < update.length; offset += 8192) {
    binary += String.fromCharCode(...update.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

export function useCollaboration(id: string | null, callbacks: Callbacks) {
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const docRef = useRef<Y.Doc | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const [status, setStatus] = useState<Status>("connecting");
  const [editors, setEditors] = useState<EditorPresence[]>([]);
  const [editorId, setEditorId] = useState<string | null>(null);

  useEffect(() => {
    setEditors([]);
    setEditorId(null);
    setStatus("connecting");
    readyRef.current = false;
    if (!id) return;
    const doc = new Y.Doc();
    docRef.current = doc;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let syncing = false;
    let pending = false;
    let sequence = 0;
    const remote = Symbol("remote");

    const send = (message: unknown) => {
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (syncing) return;
      pending = true;
      callbacksRef.current.onContent(id, readContent(doc), true);
      if (origin !== remote && readyRef.current) {
        send({ type: "update", update: encodeUpdate(update), sequence: ++sequence });
      }
    });

    const connect = () => {
      if (stopped) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${protocol}//${window.location.host}/collaboration/${id}`);
      socketRef.current = socket;
      socket.onmessage = (event: MessageEvent<string>) => {
        try {
          const message = JSON.parse(event.data) as Message;
          if (message.type === "sync" && message.update && message.editorId && message.revision !== undefined) {
            syncing = true;
            try { Y.applyUpdate(doc, decodeUpdate(message.update), remote); }
            finally { syncing = false; }
            setEditorId(message.editorId);
            readyRef.current = true;
            setStatus("live");
            callbacksRef.current.onContent(id, readContent(doc), pending, message.revision);
            // Send any edits made before a connection was interrupted.
            send({ type: "update", update: encodeUpdate(Y.encodeStateAsUpdate(doc)), sequence: ++sequence });
            send({ type: "save" });
          } else if (message.type === "update" && message.update) {
            Y.applyUpdate(doc, decodeUpdate(message.update), remote);
          } else if (message.type === "presence" && message.editors) {
            setEditors(message.editors);
          } else if (message.type === "saved" && message.revision !== undefined && (message.acknowledged ?? 0) >= sequence) {
            pending = false;
            callbacksRef.current.onSaved(id, message.revision);
          } else if (message.type === "deleted") {
            stopped = true;
            readyRef.current = false;
            socket.close();
            callbacksRef.current.onDeleted(id);
          } else if (message.type === "error") {
            callbacksRef.current.onError(message.message ?? "Collaboration failed.");
          }
        } catch {
          callbacksRef.current.onError("A collaboration message could not be read.");
        }
      };
      socket.onclose = () => {
        readyRef.current = false;
        if (stopped) return;
        setStatus("offline");
        setEditors([]);
        retry = setTimeout(connect, 1500);
      };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
      readyRef.current = false;
      docRef.current = null;
      doc.destroy();
    };
  }, [id]);

  function change(before: DocumentContent, after: DocumentContent): boolean {
    if (!readyRef.current || !docRef.current) return false;
    changeContent(docRef.current, before, after);
    return true;
  }
  function send(message: unknown): boolean {
    const socket = socketRef.current;
    if (!readyRef.current || socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }
  function sharedText(blockId: string): Y.Text | null {
    const doc = docRef.current;
    if (!doc) return null;
    if (blockId === "__title__") return doc.getText("title");
    const text = doc.getMap<Y.Map<unknown>>("blocks").get(blockId)?.get("text");
    return text instanceof Y.Text ? text : null;
  }
  function focus(blockId: string | null, start?: number, end?: number) {
    const doc = docRef.current;
    const text = blockId ? sharedText(blockId) : null;
    if (!doc || !text || start === undefined || end === undefined) {
      return send({ type: "presence", blockId });
    }
    const relative = (index: number) => encodeUpdate(Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(text, Math.max(0, Math.min(index, text.length))),
    ));
    return send({ type: "presence", blockId, anchor: relative(start), head: relative(end) });
  }
  function selection(editor: EditorPresence): { start: number; end: number } | null {
    const doc = docRef.current;
    const text = editor.blockId ? sharedText(editor.blockId) : null;
    if (!doc || !text || !editor.anchor || !editor.head) return null;
    try {
      const resolve = (value: string) => Y.createAbsolutePositionFromRelativePosition(
        Y.decodeRelativePosition(decodeUpdate(value)), doc,
      );
      const anchor = resolve(editor.anchor);
      const head = resolve(editor.head);
      if (!anchor || !head || anchor.type !== text || head.type !== text) return null;
      return { start: Math.min(anchor.index, head.index), end: Math.max(anchor.index, head.index) };
    } catch { return null; }
  }
  return {
    status, editors, editorId, change, focus, selection,
    save: () => send({ type: "save" }),
  };
}
