import PDFDocument from "pdfkit";
import type { Block } from "../collaboration/structure.js";

export function renderDocumentPdf(title: string, blocks: readonly Block[]) {
  const pdf = new PDFDocument({ size: "A4", margins: { top: 54, bottom: 54, left: 54, right: 54 } });
  const children = new Map<string | null, Block[]>();
  for (const block of blocks) {
    const siblings = children.get(block.parentId) ?? [];
    siblings.push(block);
    children.set(block.parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort((a, b) => a.position - b.position);

  pdf.font("Helvetica-Bold").fontSize(24).fillColor("#294336").text(title);
  pdf.moveDown(0.8);
  const render = (parentId: string | null, depth: number) => {
    for (const block of children.get(parentId) ?? []) {
      const x = pdf.page.margins.left + Math.min(depth, 8) * 15 + (block.type === "quote" ? 10 : 0);
      const width = pdf.page.width - pdf.page.margins.right - x;
      const font = block.type === "heading" ? "Helvetica-Bold"
        : block.type === "code" ? "Courier"
          : block.type === "quote" ? "Helvetica-Oblique" : "Helvetica";
      pdf.font(font).fontSize(block.type === "heading" ? 16 : block.type === "code" ? 10 : 11)
        .fillColor(block.type === "quote" ? "#566458" : "#252a25");
      if (block.type === "heading" && pdf.y > pdf.page.height - pdf.page.margins.bottom - 55) pdf.addPage();
      pdf.text(block.text || " ", x, pdf.y, { width, lineGap: 2 });
      pdf.moveDown(0.5);
      render(block.blockId, depth + 1);
    }
  };
  render(null, 0);
  pdf.end();
  return pdf;
}
