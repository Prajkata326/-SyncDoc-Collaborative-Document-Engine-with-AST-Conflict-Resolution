type ComparableBlock = { blockId: string; text: string; type: string; parentId: string | null; position: number };
type Change = "added" | "removed" | "changed" | "unchanged";

export function compareBlocks(before: readonly ComparableBlock[], after: readonly ComparableBlock[]) {
  const old = new Map(before.map((block) => [block.blockId, block]));
  const next = new Map(after.map((block) => [block.blockId, block]));
  const ids = [...new Set([...after.map((block) => block.blockId), ...before.map((block) => block.blockId)])];
  return ids.map((id) => {
    const left = old.get(id);
    const right = next.get(id);
    const change: Change = !left ? "added" : !right ? "removed" :
      left.text !== right.text || left.type !== right.type || left.parentId !== right.parentId ||
      left.position !== right.position ? "changed" : "unchanged";
    return { id, left, right, change };
  });
}

export function textDifference(before: string, after: string) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return {
    prefix: before.slice(0, start),
    removed: before.slice(start, before.length - end),
    added: after.slice(start, after.length - end),
    suffix: end ? before.slice(before.length - end) : "",
  };
}
