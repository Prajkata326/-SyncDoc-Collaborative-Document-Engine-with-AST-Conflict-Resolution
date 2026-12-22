import { useEffect, useState } from "react";
import type { Block } from "./collaboration/structure";
import "./history.css";

type Version = { revision: number; savedAt: string; title: string; blocks: Block[]; current: boolean };

export function VersionHistory({ documentId, onClose, onRestored }: {
  documentId: string; onClose: () => void; onRestored: () => void;
}) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/documents/${documentId}/history`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load version history.");
        return response.json() as Promise<{ versions: Version[] }>;
      })
      .then((data) => { setVersions(data.versions); setSelected(data.versions[0]?.revision ?? null); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load history."); });
    return () => controller.abort();
  }, [documentId]);
  const version = versions.find((entry) => entry.revision === selected);
  async function restore() {
    if (!version || version.current) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/documents/${documentId}/history/${version.revision}/restore`, { method: "POST" });
      if (!response.ok) throw new Error("Could not restore this version.");
      onRestored();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not restore this version.");
    } finally { setBusy(false); }
  }
  return <div className="history-overlay" onClick={onClose}>
    <section className="history-panel" role="dialog" aria-modal="true" aria-label="Version history" onClick={(event) => event.stopPropagation()}>
      <header><h2>Version history</h2><button onClick={onClose} aria-label="Close version history">×</button></header>
      {error && <p role="alert">{error}</p>}
      {!versions.length && !error && <p>Loading history…</p>}
      <div className="history-columns">
        <div className="history-list">{versions.map((entry) => <button key={entry.revision}
          className={selected === entry.revision ? "selected" : ""}
          onClick={() => { setSelected(entry.revision); setConfirm(false); }}>
          <b>Revision {entry.revision}{entry.current ? " · Current" : ""}</b>
          <small>{new Date(entry.savedAt).toLocaleString()}</small>
        </button>)}</div>
        {version && <div className="history-preview"><h3>{version.title}</h3>
          {version.blocks.map((block) => <p key={block.blockId} style={{ marginLeft: `${block.depth * 14}px` }}>
            {block.type === "heading" ? <strong>{block.text}</strong> : block.text || "Empty block"}
          </p>)}
        </div>}
      </div>
      {version && !version.current && <footer>{confirm
        ? <><span>Restore this version for all editors?</span><button disabled={busy} onClick={() => void restore()}>Confirm restore</button><button onClick={() => setConfirm(false)}>Cancel</button></>
        : <button onClick={() => setConfirm(true)}>Restore this version</button>}</footer>}
    </section>
  </div>;
}
