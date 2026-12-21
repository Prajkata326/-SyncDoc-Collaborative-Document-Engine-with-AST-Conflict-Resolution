type OutlineBlock = { blockId: string; parentId: string | null };

export function ancestorIds(blocks: readonly OutlineBlock[], id: string): string[] {
  const byId = new Map(blocks.map((block) => [block.blockId, block]));
  const seen = new Set([id]);
  const ancestors: string[] = [];
  let parent = byId.get(id)?.parentId;
  while (parent && !seen.has(parent) && byId.has(parent)) {
    seen.add(parent);
    ancestors.push(parent);
    parent = byId.get(parent)?.parentId;
  }
  return ancestors;
}

export function visibleBlocks<T extends OutlineBlock>(blocks: readonly T[], collapsed: ReadonlySet<string>): T[] {
  return blocks.filter((block) => !ancestorIds(blocks, block.blockId).some((id) => collapsed.has(id)));
}

export function parentIds(blocks: readonly OutlineBlock[]): Set<string> {
  return new Set(blocks.flatMap((block) => block.parentId ? [block.parentId] : []));
}
