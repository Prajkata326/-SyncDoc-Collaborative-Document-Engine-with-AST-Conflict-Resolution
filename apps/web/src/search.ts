export type SearchMatch = { blockId: string; start: number; end: number };

export function findDocumentMatches(
  title: string,
  blocks: readonly { blockId: string; text: string }[],
  query: string,
  limit = 1000,
): SearchMatch[] {
  if (!query || limit < 1) return [];
  const special = new Set([".", "*", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]);
  const pattern = Array.from(query, (char) => special.has(char) ? "\\" + char : char).join("");
  const expression = new RegExp(pattern, "giu");
  const matches: SearchMatch[] = [];
  const fields = [{ blockId: "__title__", text: title }, ...blocks];
  for (const field of fields) {
    for (const match of field.text.matchAll(expression)) {
      if (matches.length >= limit) break;
      const start = match.index;
      matches.push({ blockId: field.blockId, start, end: start + match[0].length });
    }
    if (matches.length === limit) break;
  }
  return matches;
}

export function filterDocuments<T extends { title: string }>(documents: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  return documents.filter((document) => document.title.toLowerCase().includes(needle));
}
