import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useCollaboration } from "./collaboration/useCollaboration";
import type { Block, BlockType } from "./collaboration/structure";
import { DocumentFind } from "./DocumentFind";
import { VersionHistory } from "./VersionHistory";
import { filterDocuments, type SearchMatch } from "./search";
import { ancestorIds, parentIds, visibleBlocks } from "./outline";
import "./find.css";
import "./outline.css";

type DocumentSummary = { id: string; title: string; revision: number; updatedAt: string };
type SyncDocument = DocumentSummary & { blocks: Block[]; createdAt: string };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  const payload = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(payload.error ?? `SyncDoc API returned ${response.status}`);
  return payload;
}

const blockNames: Record<BlockType, string> = {
  heading: "Heading",
  paragraph: "Text",
  code: "Code",
  quote: "Quote",
};

export function App() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [active, setActive] = useState<SyncDocument | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("Changes are saved to your local document database.");
  const [documentQuery, setDocumentQuery] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const pendingMatch = useRef<SearchMatch | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const activeRef = useRef<SyncDocument | null>(null);
  activeRef.current = active;
  const collaboration = useCollaboration(active?.id ?? null, {
    onContent(id, content, pending, revision) {
      const current = activeRef.current;
      if (!current || current.id !== id) return;
      const next = { ...current, ...content, ...(revision === undefined ? {} : { revision }) };
      activeRef.current = next;
      setActive(next);
      setDirty(pending);
      if (pending) setNotice("Saving collaboration changes…");
    },
    onSaved(id, revision) {
      const current = activeRef.current;
      if (!current || current.id !== id) return;
      const next = { ...current, revision, updatedAt: new Date().toISOString() };
      activeRef.current = next;
      setActive(next);
      setDocuments((items) => items.map((item) => item.id === id
        ? { id, title: next.title, revision, updatedAt: next.updatedAt } : item));
      setDirty(false);
      setSaving(false);
      setError("");
      setNotice("Saved");
    },
    onDeleted(id) { documentDeleted(id); },
    onError(message) {
      setError(message);
      setSaving(false);
    },
  });

  useEffect(() => { void refreshDocuments(); }, []);
  useEffect(() => {
    setFindOpen(false);
    setOutlineOpen(false);
    setHistoryOpen(false);
    setCollapsed(new Set());
    pendingMatch.current = null;
  }, [active?.id]);
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (active && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFindOpen(true);
        document.getElementById("document-find-input")?.focus();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [active?.id]);
  useEffect(() => {
    if (collaboration.status === "offline") setSaving(false);
  }, [collaboration.status]);

  async function refreshDocuments(preferredId?: string) {
    setLoading(true);
    setError("");
    try {
      const result = await api<{ documents: DocumentSummary[] }>("/documents");
      setDocuments(result.documents);
      if (result.documents.length === 0) {
        setActive(null);
        setDirty(false);
      } else {
        const chosen = result.documents.find((document) => document.id === preferredId) ?? result.documents[0]!;
        const detail = await api<{ document: SyncDocument }>(`/documents/${chosen.id}`);
        setActive(detail.document);
        setDirty(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not connect to SyncDoc");
    } finally { setLoading(false); }
  }

  async function openDocument(id: string) {
    if (dirty && !window.confirm("Discard the unsaved edits in this document?")) return;
    setLoading(true);
    setError("");
    try {
      const result = await api<{ document: SyncDocument }>(`/documents/${id}`);
      setActive(result.document);
      setDirty(false);
      setNotice("Document loaded.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load document");
    } finally { setLoading(false); }
  }

  async function createDocument() {
    if (dirty && !window.confirm("Discard the unsaved edits in this document?")) return;
    setSaving(true);
    setError("");
    try {
      const result = await api<{ document: SyncDocument }>("/documents", {
        method: "POST",
        body: JSON.stringify({ title: "Untitled document", blocks: [] }),
      });
      setActive(result.document);
      setDocuments((current) => [
        { id: result.document.id, title: result.document.title, revision: result.document.revision, updatedAt: result.document.updatedAt },
        ...current,
      ]);
      setDirty(false);
      setNotice("Document created.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create document");
    } finally { setSaving(false); }
  }

  function documentDeleted(id: string) {
    setDocuments((current) => current.filter((document) => document.id !== id));
    if (activeRef.current?.id === id) {
      activeRef.current = null;
      setActive(null);
      setDirty(false);
      setSaving(false);
      setFindOpen(false);
      setNotice("Document deleted.");
    }
  }

  async function deleteDocument(document: DocumentSummary) {
    const updated = new Date(document.updatedAt).toLocaleString();
    if (!window.confirm(`Permanently delete "${document.title}" (updated ${updated}) for all editors?`)) return;
    setDeletingId(document.id);
    setError("");
    try {
      await api<void>(`/documents/${document.id}`, { method: "DELETE" });
      documentDeleted(document.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete document");
    } finally { setDeletingId(null); }
  }

  function saveDocument(event?: FormEvent) {
    event?.preventDefault();
    if (!active || !dirty) return;
    setError("");
    if (collaboration.save()) setSaving(true);
    else setError("Reconnect before saving this document.");
  }

  function changeDocument(update: (document: SyncDocument) => SyncDocument) {
    const current = activeRef.current;
    if (current) collaboration.change(current, update(current));
  }

  function addBlock(type: BlockType) {
    if (!active) return;
    const rootPositions = active.blocks.filter((block) => block.parentId === null).map((block) => block.position);
    const position = rootPositions.length ? Math.max(...rootPositions) + 1 : 0;
    const block: Block = { blockId: crypto.randomUUID(), type, text: "", parentId: null, position, ancestry: [], depth: 0 };
    changeDocument((document) => ({ ...document, blocks: [...document.blocks, block] }));
  }

  function updateBlock(blockId: string, update: Partial<Pick<Block, "text" | "type">>) {
    changeDocument((document) => ({
      ...document,
      blocks: document.blocks.map((block) => block.blockId === blockId ? { ...block, ...update } : block),
    }));
  }

  function indentBlock(blockId: string) {
    if (!active) return;
    const index = active.blocks.findIndex((block) => block.blockId === blockId);
    const block = active.blocks[index];
    const previous = active.blocks[index - 1];
    if (!block || !previous) return;
    let ancestor: Block | undefined = previous;
    while (ancestor) {
      if (ancestor.blockId === blockId) return;
      ancestor = ancestor.parentId ? active.blocks.find((item) => item.blockId === ancestor?.parentId) : undefined;
    }
    const positions = active.blocks.filter((item) => item.parentId === previous.blockId).map((item) => item.position);
    const position = positions.length ? Math.max(...positions) + 1 : 0;
    changeDocument((document) => ({
      ...document,
      blocks: document.blocks.map((item) => item.blockId === blockId ? { ...item, parentId: previous.blockId, position } : item),
    }));
  }

  function outdentBlock(blockId: string) {
    if (!active) return;
    const block = active.blocks.find((item) => item.blockId === blockId);
    const parent = block?.parentId ? active.blocks.find((item) => item.blockId === block.parentId) : undefined;
    if (!block || !parent) return;
    const parentId = parent.parentId;
    const positions = active.blocks.filter((item) => item.parentId === parentId && item.blockId !== blockId).map((item) => item.position);
    const position = positions.length ? Math.max(...positions) + 1 : 0;
    changeDocument((document) => ({
      ...document,
      blocks: document.blocks.map((item) => item.blockId === blockId ? { ...item, parentId, position } : item),
    }));
  }

  function deleteBlock(blockId: string) {
    if (!active || !window.confirm("Delete this block and its nested blocks?")) return;
    const removed = new Set([blockId]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const block of active.blocks) {
        if (block.parentId && removed.has(block.parentId) && !removed.has(block.blockId)) {
          removed.add(block.blockId);
          expanded = true;
        }
      }
    }
    changeDocument((document) => ({ ...document, blocks: document.blocks.filter((block) => !removed.has(block.blockId)) }));
  }

  const nestingDepth = (block: Block) => {
    let depth = 0;
    let parentId = block.parentId;
    while (parentId && depth < 8) {
      depth += 1;
      parentId = active?.blocks.find((item) => item.blockId === parentId)?.parentId ?? null;
    }
    return depth;
  };
  const parents = parentIds(active?.blocks ?? []);
  const documentWords = active?.blocks.reduce((total, block) => {
    const words = block.text.trim().match(/\S+/g);
    return total + (words?.length ?? 0);
  }, 0) ?? 0;
  const readingMinutes = Math.ceil(documentWords / 200);

  function announceSelection(blockId: string, target: HTMLInputElement | HTMLTextAreaElement) {
    collaboration.focus(blockId, target.selectionStart ?? 0, target.selectionEnd ?? 0);
  }

  function focusMatch(match: SearchMatch) {
    const element = match.blockId === "__title__"
      ? document.querySelector<HTMLInputElement>(".document-title")
      : document.getElementById(`block-${match.blockId}`)?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    if (!element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(match.start, match.end);
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    collaboration.focus(match.blockId, match.start, match.end);
  }

  function navigateToMatch(match: SearchMatch) {
    if (match.blockId === "__title__" || !active) {
      focusMatch(match);
      return;
    }
    const ancestors = ancestorIds(active.blocks, match.blockId);
    if (!ancestors.some((id) => collapsed.has(id))) {
      focusMatch(match);
      return;
    }
    pendingMatch.current = match;
    setCollapsed((previous) => new Set([...previous].filter((id) => !ancestors.includes(id))));
  }

  useEffect(() => {
    if (pendingMatch.current) {
      const match = pendingMatch.current;
      pendingMatch.current = null;
      focusMatch(match);
    }
  }, [collapsed]);

  function toggleFold(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function remoteSelections(blockId: string, text: string) {
    return collaboration.editors.filter((editor) => editor.id !== collaboration.editorId && editor.blockId === blockId).map((editor) => {
      const range = collaboration.selection(editor);
      if (!range) return null;
      const start = Math.min(range.start, text.length);
      const end = Math.min(range.end, text.length);
      return <div className="remote-selection" key={editor.id}>
        <span className="remote-name">{editor.name}</span>
        <span>{start > 24 ? "…" : ""}{text.slice(Math.max(0, start - 24), start)}</span>
        {end > start && <mark>{text.slice(start, Math.min(end, start + 80))}{end - start > 80 ? "…" : ""}</mark>}
        <i className="remote-caret" aria-label="Cursor"/>
        <span>{text.slice(end, end + 24)}{end + 24 < text.length ? "…" : ""}</span>
      </div>;
    });
  }

  return <div className="syncdoc-shell">
    <aside className="sidebar">
      <a className="brand" href="#editor"><span className="brand-mark">S</span><span>sync<span className="brand-light">doc</span><small>STRUCTURED WRITING</small></span></a>
      <div className="side-section-label">WORKSPACE</div>
      <div className="workspace-pill"><span className="workspace-dot"/> Local workspace <span className="workspace-chevron">⌄</span></div>
      <div className="side-section-label docs-label">DOCUMENTS <span>{documents.length}</span></div>
      <input className="document-filter" value={documentQuery} onChange={(event) => setDocumentQuery(event.target.value)} placeholder="Filter documents" aria-label="Filter documents"/>
      <div className="document-nav">{filterDocuments(documents, documentQuery).map((document) => <div className="document-nav-row" key={document.id}>
        <button className={`document-nav-item${active?.id === document.id ? " selected" : ""}`} onClick={() => void openDocument(document.id)} disabled={loading}><span className="doc-icon">▤</span><span>{document.title}</span>{active?.id === document.id && <i/>}</button>
        <button className="delete-document" type="button" onClick={() => void deleteDocument(document)} disabled={deletingId !== null} title={`Delete ${document.title}`} aria-label={`Delete ${document.title}`}>×</button>
      </div>)}
        {documentQuery && !filterDocuments(documents, documentQuery).length && <p className="no-documents">No matching documents</p>}
      </div>
      <button className="new-document" onClick={() => void createDocument()} disabled={saving}>＋ <span>New document</span></button>
      <div className="sidebar-bottom"><div className="phase-card"><span className="phase-mark">✳</span><b>Live workspace</b><p>Open the same document in another tab to write together.</p></div><div className="profile"><span className="profile-avatar">SD</span><span className="profile-copy"><b>{collaboration.editors.find((editor) => editor.id === collaboration.editorId)?.name ?? "SyncDoc"}</b><small>Local workspace</small></span></div></div>
    </aside>

    <main className="editor-main" id="editor">
      <header className="editor-topbar"><div className="breadcrumbs">Workspace <span>/</span> <b>{active?.title ?? "Documents"}</b></div><div className="top-actions">
        <span className={`save-state${dirty ? " dirty" : ""}`}><i/>{active ? collaboration.status === "live" ? dirty ? "Saving…" : "Live · saved" : collaboration.status === "offline" ? "Reconnecting…" : "Connecting…" : notice}</span>
        {active && <button className="export-button" type="button" onClick={() => setFindOpen((open) => !open)} aria-expanded={findOpen}>Find</button>}
        {active && <button className="export-button" type="button" onClick={() => setOutlineOpen((open) => !open)} aria-expanded={outlineOpen}>Outline</button>}
        {active && <button className="export-button" type="button" disabled={dirty || collaboration.status !== "live"} onClick={() => setHistoryOpen(true)}>Version history</button>}
        {active && !dirty && <a className="export-button" href={`/api/documents/${active.id}/export`} aria-label="Download document as HTML">Export HTML</a>}
        {active && !dirty && <a className="export-button" href={`/api/documents/${active.id}/export.pdf`} aria-label="Download document as PDF">PDF</a>}
        <button className="save-button" onClick={() => saveDocument()} disabled={!active || !dirty || saving || collaboration.status !== "live"}>{saving ? "Saving…" : "Save now"}</button>
      </div></header>
      {error && <div className="error-banner" role="alert"><span>!</span>{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
      {active && findOpen && <DocumentFind key={active.id} title={active.title} blocks={active.blocks} onNavigate={navigateToMatch} onClose={() => setFindOpen(false)}/>}
      {active && historyOpen && <VersionHistory key={active.id} documentId={active.id} onClose={() => setHistoryOpen(false)} onRestored={() => setNotice("Version restored")}/>}
      <section className="editor-content">
        {loading ? <div className="loading-state"><span className="loader"/>Loading SyncDoc…</div> : !active ? <div className="welcome-card"><div className="welcome-symbol">S</div><p className="eyebrow">YOUR DOCUMENT WORKSPACE</p><h1>Think in blocks.<br/><em>Write together.</em></h1><p className="welcome-copy">SyncDoc keeps documents structured, so changes can be tracked and shared without overwriting each other.</p><button className="primary-button" onClick={() => void createDocument()} disabled={saving}>Create your first document <span>→</span></button><small>Collaborative editing with live block presence</small></div> : <fieldset className="editor-fields" disabled={collaboration.status !== "live"}>
          <div className="document-toolbar"><div><div className="document-kicker"><span className="live-badge"><i/>{collaboration.status === "live" ? "LIVE DOCUMENT" : "CONNECTING"}</span><span>Revision {active.revision}</span></div><input className="document-title" value={active.title} maxLength={160} onFocus={(event) => announceSelection("__title__", event.currentTarget)} onSelect={(event) => announceSelection("__title__", event.currentTarget)} onBlur={() => collaboration.focus(null)} onChange={(event) => changeDocument((document) => ({ ...document, title: event.target.value }))} aria-label="Document title"/>{remoteSelections("__title__", active.title)}<p className="document-subtitle">{collaboration.editors.length} {collaboration.editors.length === 1 ? "editor" : "editors"} connected · Changes save automatically</p><p className="document-stats" aria-label="Document statistics"><span>{active.blocks.length} {active.blocks.length === 1 ? "block" : "blocks"}</span><span>{documentWords} {documentWords === 1 ? "word" : "words"}</span><span>{readingMinutes} min read</span></p>
            <div className="presence-list">{collaboration.editors.map((editor) => <span key={editor.id} className="presence-chip">{editor.name}{editor.id === collaboration.editorId ? " (you)" : ""}</span>)}</div>
          </div><div className="document-meta"><span>Updated</span><b>{new Date(active.updatedAt).toLocaleString()}</b></div></div>
          <div className="block-toolbar"><span>ADD BLOCK</span>{(["heading", "paragraph", "code", "quote"] as const).map((type) => <button key={type} onClick={() => addBlock(type)}><b>{type === "heading" ? "H" : type === "paragraph" ? "¶" : type === "code" ? "⌘" : "❝"}</b>{blockNames[type]}</button>)}</div>
          {outlineOpen && <nav className="outline-panel" aria-label="Document outline">
            <div className="outline-header"><strong>Document outline</strong><div className="outline-actions">
              <button type="button" onClick={() => setCollapsed(new Set(parentIds(active.blocks)))}>Collapse all</button>
              <button type="button" onClick={() => setCollapsed(new Set())}>Expand all</button>
            </div></div>
            {active.blocks.length ? <div className="outline-list">{active.blocks.map((block) => <button type="button" key={block.blockId}
              style={{ marginLeft: `${nestingDepth(block) * 14}px` }}
              onClick={() => navigateToMatch({ blockId: block.blockId, start: 0, end: 0 })}>
              {blockNames[block.type]} · {block.text.trim().split("\n")[0].slice(0, 70) || "Untitled"}
            </button>)}</div> : <p className="outline-empty">Add a block to build the outline.</p>}
          </nav>}
          <div className="blocks-list">{active.blocks.length ? visibleBlocks(active.blocks, collapsed).map((block) => <article id={`block-${block.blockId}`} key={block.blockId} className={`block-card block-${block.type}`} style={{ marginLeft: `${nestingDepth(block) * 23}px` }}>
            <div className="block-topline"><div className="block-labels"><span className={`block-type block-type-${block.type}`}>{blockNames[block.type]}</span>{collaboration.editors.filter((editor) => editor.blockId === block.blockId && editor.id !== collaboration.editorId).map((editor) => <span key={editor.id} className="presence-chip">{editor.name} editing</span>)}</div><div className="block-actions">{parents.has(block.blockId) && <button className="fold-button" type="button" aria-expanded={!collapsed.has(block.blockId)} onClick={() => toggleFold(block.blockId)}>{collapsed.has(block.blockId) ? "Expand" : "Collapse"}</button>}<button title="Indent under previous block" aria-label="Indent block" onClick={() => indentBlock(block.blockId)} disabled={active.blocks[0]?.blockId === block.blockId}>→</button><button title="Outdent block" aria-label="Outdent block" onClick={() => outdentBlock(block.blockId)} disabled={!block.parentId}>←</button><button title="Delete block and its children" aria-label="Delete block" onClick={() => deleteBlock(block.blockId)}>×</button></div></div>
            {block.type === "heading" ? <input className="block-heading-input" value={block.text} maxLength={20000} onFocus={(event) => announceSelection(block.blockId, event.currentTarget)} onSelect={(event) => announceSelection(block.blockId, event.currentTarget)} onBlur={() => collaboration.focus(null)} onChange={(event) => updateBlock(block.blockId, { text: event.target.value })} placeholder="Section heading" aria-label="Heading block"/> : <textarea className={block.type === "code" ? "block-text block-code" : `block-text block-text-${block.type}`} value={block.text} maxLength={20000} onFocus={(event) => announceSelection(block.blockId, event.currentTarget)} onSelect={(event) => announceSelection(block.blockId, event.currentTarget)} onBlur={() => collaboration.focus(null)} onChange={(event) => updateBlock(block.blockId, { text: event.target.value })} placeholder={block.type === "code" ? "Write code…" : block.type === "quote" ? "Add a quote…" : "Start writing…"} rows={Math.max(2, Math.min(8, block.text.split("\n").length + 1))} spellCheck={block.type !== "code"} aria-label={`${blockNames[block.type]} block`}/>}
            {remoteSelections(block.blockId, block.text)}
            <div className="block-footer"><span>{block.blockId.slice(0, 8)}</span><label>Type <select value={block.type} onChange={(event) => updateBlock(block.blockId, { type: event.target.value as BlockType })}>{Object.entries(blockNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><span>{block.text.length} chars</span></div>
          </article>) : <div className="empty-blocks"><span>¶</span><b>This document is ready for its first block.</b><p>Add a heading, paragraph, quote, or code block to begin.</p></div>}</div>
          <p className="editor-hint"><span>⌘</span> Your document structure is saved as blocks, not one long text field. Use the arrows to nest and organize sections.</p>
        </fieldset>}
      </section>
    </main>
  </div>;
}

