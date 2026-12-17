import type { Types } from "mongoose";

type ExportBlock = {
  blockId: string;
  type: "heading" | "paragraph" | "code" | "quote";
  text: string;
  parentId: string | null;
  position: number;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]!);
}

export function renderDocumentHtml(title: string, blocks: readonly ExportBlock[], id: Types.ObjectId): string {
  const children = new Map<string | null, ExportBlock[]>();
  for (const block of blocks) {
    const siblings = children.get(block.parentId) ?? [];
    siblings.push(block);
    children.set(block.parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort((left, right) => left.position - right.position);

  const renderChildren = (parentId: string | null): string => (children.get(parentId) ?? []).map((block) => {
    const text = escapeHtml(block.text).replace(/\r\n?/g, "\n").replace(/\n/g, "<br>\n");
    const content = block.type === "heading" ? `<h2>${text}</h2>`
      : block.type === "code" ? `<pre><code>${escapeHtml(block.text)}</code></pre>`
        : block.type === "quote" ? `<blockquote>${text}</blockquote>`
          : `<p>${text}</p>`;
    return `<section data-block-id="${escapeHtml(block.blockId)}">${content}${renderChildren(block.blockId)}</section>`;
  }).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="syncdoc-document-id" content="${id.toString()}">
  <title>${escapeHtml(title)}</title>
  <style>body{max-width:760px;margin:3rem auto;padding:0 1rem;font:16px/1.7 system-ui,sans-serif;color:#252a25}h1,h2{line-height:1.2}section{margin:1rem 0 1rem 1.25rem}pre{overflow:auto;padding:1rem;background:#f3f4f2;border-radius:.5rem}blockquote{margin-left:0;padding-left:1rem;border-left:3px solid #8b9e8d;color:#565f56}</style>
</head>
<body>
  <main>
    <h1>${escapeHtml(title)}</h1>
    ${renderChildren(null)}
  </main>
</body>
</html>`;
}
