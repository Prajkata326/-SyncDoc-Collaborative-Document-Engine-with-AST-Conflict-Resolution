import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type BlockType = "heading" | "paragraph" | "code" | "quote";
type Block = {
  blockId: string;
  type: BlockType;
  text: string;
  parentId: string | null;
  position: number;
  ancestry: string[];
  depth: number;
};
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

  useEffect(() => { void refreshDocuments(); }, []);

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

  async function saveDocument(event?: FormEvent) {
    event?.preventDefault();
    if (!active || !dirty) return;
    setSaving(true);
    setError("");
    try {
      const result = await api<{ document: SyncDocument }>(`/documents/${active.id}`, {
        method: "PUT",
        body: JSON.stringify({ title: active.title, blocks: active.blocks, revision: active.revision }),
      });
      setActive(result.document);
      setDocuments((current) => current.map((document) => document.id === result.document.id
        ? { id: result.document.id, title: result.document.title, revision: result.document.revision, updatedAt: result.document.updatedAt }
        : document));
      setDirty(false);
      setNotice(`Saved · revision ${result.document.revision}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save document");
    } finally { setSaving(false); }
  }

  function changeDocument(update: (document: SyncDocument) => SyncDocument) {
    setActive((current) => current ? update(current) : current);
    setDirty(true);
    setNotice("Unsaved changes");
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

  return <div className="syncdoc-shell">
    <aside className="sidebar">
      <a className="brand" href="#editor"><span className="brand-mark">S</span><span>sync<span className="brand-light">doc</span><small>STRUCTURED WRITING</small></span></a>
      <div className="side-section-label">WORKSPACE</div>
      <div className="workspace-pill"><span className="workspace-dot"/> Local workspace <span className="workspace-chevron">⌄</span></div>
      <div className="side-section-label docs-label">DOCUMENTS <span>{documents.length}</span></div>
      <div className="document-nav">{documents.map((document) => <button key={document.id} className={`document-nav-item${active?.id === document.id ? " selected" : ""}`} onClick={() => void openDocument(document.id)} disabled={loading}><span className="doc-icon">▤</span><span>{document.title}</span>{active?.id === document.id && <i/>}</button>)}</div>
      <button className="new-document" onClick={() => void createDocument()} disabled={saving}>＋ <span>New document</span></button>
      <div className="sidebar-bottom"><div className="phase-card"><span className="phase-mark">✳</span><b>Foundation mode</b><p>Documents are stored in MongoDB. Live multi-user sync is the next phase.</p></div><div className="profile"><span className="profile-avatar">SD</span><span className="profile-copy"><b>SyncDoc</b><small>Local prototype</small></span></div></div>
    </aside>

    <main className="editor-main" id="editor">
      <header className="editor-topbar"><div className="breadcrumbs">Workspace <span>/</span> <b>{active?.title ?? "Documents"}</b></div><div className="top-actions"><span className={`save-state${dirty ? " dirty" : ""}`}><i/>{saving ? "Saving…" : dirty ? "Unsaved changes" : notice}</span>{active && <a className="export-button" href={`/api/documents/${active.id}/export`} aria-label="Download document as HTML">Export HTML</a>}<button className="save-button" onClick={() => void saveDocument()} disabled={!active || !dirty || saving}>{saving ? "Saving…" : "Save changes"}</button></div></header>
      {error && <div className="error-banner" role="alert"><span>!</span>{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
      <section className="editor-content">
        {loading ? <div className="loading-state"><span className="loader"/>Loading SyncDoc…</div> : !active ? <div className="welcome-card"><div className="welcome-symbol">S</div><p className="eyebrow">YOUR DOCUMENT WORKSPACE</p><h1>Think in blocks.<br/><em>Write together.</em></h1><p className="welcome-copy">SyncDoc keeps documents structured, so changes can be tracked and shared without overwriting each other.</p><button className="primary-button" onClick={() => void createDocument()} disabled={saving}>Create your first document <span>→</span></button><small>MongoDB persistence is ready · Live collaboration is coming next</small></div> : <>
          <div className="document-toolbar"><div><div className="document-kicker"><span className="live-badge"><i/>LOCAL DRAFT</span><span>Revision {active.revision}</span></div><input className="document-title" value={active.title} maxLength={160} onChange={(event) => changeDocument((document) => ({ ...document, title: event.target.value }))} aria-label="Document title"/><p className="document-subtitle">A structured document · saved with revision checks</p></div><div className="document-meta"><span>Updated</span><b>{new Date(active.updatedAt).toLocaleString()}</b></div></div>
          <div className="block-toolbar"><span>ADD BLOCK</span>{(["heading", "paragraph", "code", "quote"] as const).map((type) => <button key={type} onClick={() => addBlock(type)}><b>{type === "heading" ? "H" : type === "paragraph" ? "¶" : type === "code" ? "⌘" : "❝"}</b>{blockNames[type]}</button>)}</div>
          <div className="blocks-list">{active.blocks.length ? active.blocks.map((block, index) => <article key={block.blockId} className={`block-card block-${block.type}`} style={{ marginLeft: `${nestingDepth(block) * 23}px` }}>
            <div className="block-topline"><span className={`block-type block-type-${block.type}`}>{blockNames[block.type]}</span><div className="block-actions"><button title="Indent under previous block" aria-label="Indent block" onClick={() => indentBlock(block.blockId)} disabled={index === 0}>→</button><button title="Outdent block" aria-label="Outdent block" onClick={() => outdentBlock(block.blockId)} disabled={!block.parentId}>←</button><button title="Delete block and its children" aria-label="Delete block" onClick={() => deleteBlock(block.blockId)}>×</button></div></div>
            {block.type === "heading" ? <input className="block-heading-input" value={block.text} onChange={(event) => updateBlock(block.blockId, { text: event.target.value })} placeholder="Section heading" aria-label="Heading block"/> : <textarea className={block.type === "code" ? "block-text block-code" : `block-text block-text-${block.type}`} value={block.text} onChange={(event) => updateBlock(block.blockId, { text: event.target.value })} placeholder={block.type === "code" ? "Write code…" : block.type === "quote" ? "Add a quote…" : "Start writing…"} rows={Math.max(2, Math.min(8, block.text.split("\n").length + 1))} spellCheck={block.type !== "code"} aria-label={`${blockNames[block.type]} block`}/>} 
            <div className="block-footer"><span>{block.blockId.slice(0, 8)}</span><label>Type <select value={block.type} onChange={(event) => updateBlock(block.blockId, { type: event.target.value as BlockType })}>{Object.entries(blockNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><span>{block.text.length} chars</span></div>
          </article>) : <div className="empty-blocks"><span>¶</span><b>This document is ready for its first block.</b><p>Add a heading, paragraph, quote, or code block to begin.</p></div>}</div>
          <p className="editor-hint"><span>⌘</span> Your document structure is saved as blocks, not one long text field. Use the arrows to nest and organize sections.</p>
        </>}
      </section>
    </main>
  </div>;
}
