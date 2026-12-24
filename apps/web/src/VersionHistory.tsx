import { useEffect, useState } from "react";
import type { Block } from "./collaboration/structure";
import { compareBlocks, textDifference } from "./compare";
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
  const [comparing, setComparing] = useState(false);
  const [baseline, setBaseline] = useState<number | null>(null);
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
  const previous = versions.find((entry) => entry.revision === baseline);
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
      {versions.length > 1 && <button className="compare-toggle" onClick={() => {
        setComparing(!comparing);
        setConfirm(false);
        if (!comparing) {
          setSelected(versions[0].revision);
          setBaseline(versions[1].revision);
        }
      }}>{comparing ? "Back to preview" : "Compare revisions"}</button>}
      {error && <p role="alert">{error}</p>}
      {!versions.length && !error && <p>Loading history…</p>}
      {comparing && previous && version ? <div className="comparison">
        <div className="comparison-selectors">
          <label>Left revision <select value={baseline ?? ""} onChange={(event) => setBaseline(Number(event.target.value))}>
            {versions.map((entry) => <option key={entry.revision} value={entry.revision}>Revision {entry.revision}</option>)}
          </select></label>
          <label>Right revision <select value={selected ?? ""} onChange={(event) => setSelected(Number(event.target.value))}>
            {versions.map((entry) => <option key={entry.revision} value={entry.revision}>Revision {entry.revision}</option>)}
          </select></label>
        </div>
        <ComparisonSummary before={previous.blocks} after={version.blocks}/>
        <CompareRow label="Title" left={previous.title} right={version.title}/>
        {compareBlocks(previous.blocks, version.blocks).filter((row) => row.change !== "unchanged").map((row) =>
          <CompareRow key={row.id} label={`${row.change} · ${row.right?.type ?? row.left?.type}`}
            left={row.left?.text} right={row.right?.text}/>)}
        {previous.title === version.title && compareBlocks(previous.blocks, version.blocks).every((row) => row.change === "unchanged") &&
          <p>No changes between these revisions.</p>}
      </div> : <div className="history-columns">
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
      </div>}
      {!comparing && version && !version.current && <footer>{confirm
        ? <><span>Restore this version for all editors?</span><button disabled={busy} onClick={() => void restore()}>Confirm restore</button><button onClick={() => setConfirm(false)}>Cancel</button></>
        : <button onClick={() => setConfirm(true)}>Restore this version</button>}</footer>}
    </section>
  </div>;
}

function ComparisonSummary({ before, after }: { before: Block[]; after: Block[] }) {
  const changes = compareBlocks(before, after);
  const added = changes.filter((row) => row.change === "added").length;
  const removed = changes.filter((row) => row.change === "removed").length;
  const changed = changes.filter((row) => row.change === "changed").length;
  return <p className="comparison-summary" aria-live="polite">
    {added} added · {removed} removed · {changed} changed blocks
  </p>;
}

function CompareRow({ label, left, right }: { label: string; left?: string; right?: string }) {
  const diff = textDifference(left ?? "", right ?? "");
  return <div className="comparison-row">
    <small>{label}</small>
    <div className="comparison-pair">
      <div>{left === undefined ? "—" : <>{diff.prefix}{diff.removed && <del>{diff.removed}</del>}{diff.suffix}</>}</div>
      <div>{right === undefined ? "—" : <>{diff.prefix}{diff.added && <ins>{diff.added}</ins>}{diff.suffix}</>}</div>
    </div>
  </div>;
}
