import { useEffect, useMemo, useRef, useState } from "react";
import { findDocumentMatches, type SearchMatch } from "./search";

type Props = {
  title: string;
  blocks: readonly { blockId: string; text: string }[];
  onNavigate: (match: SearchMatch) => void;
  onClose: () => void;
};

export function DocumentFind({ title, blocks, onNavigate, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => findDocumentMatches(title, blocks, query), [title, blocks, query]);
  const current = selected < matches.length ? selected : -1;

  useEffect(() => { inputRef.current?.focus(); }, []);

  function navigate(direction: 1 | -1) {
    if (!matches.length) return;
    const next = current < 0
      ? direction === 1 ? 0 : matches.length - 1
      : (current + direction + matches.length) % matches.length;
    setSelected(next);
    const match = matches[next];
    if (match) onNavigate(match);
  }

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "F3") {
        event.preventDefault();
        navigate(event.shiftKey ? -1 : 1);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  return <div className="document-find" role="search" aria-label="Find in document">
    <label htmlFor="document-find-input">Find in document</label>
    <input id="document-find-input" ref={inputRef} value={query} placeholder="Search title and blocks"
      onChange={(event) => { setQuery(event.target.value); setSelected(-1); }}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); navigate(event.shiftKey ? -1 : 1); }
      }}/>
    <span className="find-count" aria-live="polite">{query ? `${current + 1} / ${matches.length}${matches.length === 1000 ? "+" : ""}` : "0 / 0"}</span>
    <button type="button" onClick={() => navigate(-1)} disabled={!matches.length} aria-label="Previous match">↑</button>
    <button type="button" onClick={() => navigate(1)} disabled={!matches.length} aria-label="Next match">↓</button>
    <button type="button" onClick={onClose} aria-label="Close find">×</button>
  </div>;
}
