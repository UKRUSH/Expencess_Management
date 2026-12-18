import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { csvFilename } from "@/lib/export/csv";

/**
 * Printable PDF documents for reports (spec §6 "Printable/PDF report"): ledger
 * name, currency, period, generation time, totals and tables, with clean page
 * breaks. A4 portrait; table headers repeat on every page; each page has a
 * footer with "Page x of y".
 *
 * Text uses the built-in Helvetica (WinAnsi) so nothing has to be embedded.
 * Characters it can't show (for example Sinhala) print as "?"; the CSV export
 * keeps the exact text.
 */

export type Tone = "income" | "expense";

export interface SummaryRow {
  label: string;
  value: string;
  /** Bold line, e.g. a closing balance. */
  emphasis?: boolean;
  tone?: Tone;
}

export interface TableColumn {
  header: string;
  /** Relative width; columns share the page width in proportion. */
  width: number;
  align?: "left" | "right";
}

export interface TableRow {
  cells: (string | null | undefined)[];
  /** Bold total row with a rule above it. */
  emphasis?: boolean;
  /** Greyed-out row, e.g. a future month. */
  muted?: boolean;
}

export type PdfBlock =
  | { type: "summary"; title?: string; rows: SummaryRow[] }
  | { type: "table"; title?: string; columns: TableColumn[]; rows: TableRow[]; empty?: string }
  | { type: "note"; text: string };

export interface PdfDocumentSpec {
  appName: string;
  /** e.g. "Monthly summary". */
  title: string;
  /** Key facts under the title: Ledger, Currency, Period, Generated. */
  meta: [string, string][];
  blocks: PdfBlock[];
  /** Small print under the last block. */
  footnote?: string;
}

// ---------------------------------------------------------------------------
// Layout constants (points; A4 = 595.28 x 841.89)
// ---------------------------------------------------------------------------
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 44;
const MARGIN_TOP = 48;
const MARGIN_BOTTOM = 56;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const BODY = 9;
const SMALL = 7.5;
const LINE = 1.35;
const CELL_PAD_X = 6;
const CELL_PAD_Y = 5;
const MAX_CELL_LINES = 3;

const C = {
  ink: rgb(0.09, 0.11, 0.15),
  muted: rgb(0.4, 0.43, 0.48),
  faint: rgb(0.62, 0.64, 0.68),
  rule: rgb(0.86, 0.88, 0.91),
  zebra: rgb(0.972, 0.976, 0.984),
  headBg: rgb(0.925, 0.945, 0.975),
  brand: rgb(0.0, 0.36, 0.69),
  brandDeep: rgb(0.06, 0.24, 0.5),
  income: rgb(0.05, 0.47, 0.27),
  expense: rgb(0.72, 0.16, 0.12),
};

/** Typographic characters outside WinAnsi, mapped to close equivalents. */
const REPLACEMENTS: Record<string, string> = {
  "−": "-", // minus sign
  "–": "-", // en dash
  "—": "-", // em dash
  "…": "...",
  " ": " ",
  " ": " ",
};

class Writer {
  private page!: PDFPage;
  private y = 0;
  private readonly encodable = new Map<string, boolean>();

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.newPage();
  }

  // ---- text helpers --------------------------------------------------------
  /** Make text printable with the standard font: replace or "?" what it can't encode. */
  clean(text: string): string {
    let out = "";
    for (const ch of text.normalize("NFC")) {
      const replacement = REPLACEMENTS[ch];
      if (replacement !== undefined) {
        out += replacement;
        continue;
      }
      let ok = this.encodable.get(ch);
      if (ok === undefined) {
        try {
          this.regular.widthOfTextAtSize(ch, BODY);
          ok = true;
        } catch {
          ok = false;
        }
        this.encodable.set(ch, ok);
      }
      out += ok ? ch : "?";
    }
    return out.replace(/[\r\n\t]+/g, " ");
  }

  width(text: string, size: number, font = this.regular) {
    return font.widthOfTextAtSize(text, size);
  }

  /** Shorten to fit `max` points, ending in "...". */
  fit(text: string, max: number, size: number, font = this.regular): string {
    if (this.width(text, size, font) <= max) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.width(text.slice(0, mid) + "...", size, font) <= max) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo).trimEnd() + "...";
  }

  /** Word-wrap to `max` points, at most `maxLines` lines (the last one shortened). */
  wrap(text: string, max: number, size: number, font = this.regular, maxLines = MAX_CELL_LINES): string[] {
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (this.width(candidate, size, font) <= max) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
    if (current && lines.length < maxLines) lines.push(current);
    if (lines.length === 0) return [""];
    // Text left over after the last allowed line: end that line with "...".
    const truncated = words.join(" ").length > lines.join(" ").length;
    return lines.map((line, i) => {
      if (!truncated || i < lines.length - 1) return this.fit(line, max, size, font);
      const marked = `${line}...`;
      return this.width(marked, size, font) <= max ? marked : this.fit(marked, max, size, font);
    });
  }

  text(text: string, x: number, y: number, size: number, opts: { font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) {
    this.page.drawText(text, { x, y, size, font: opts.font ?? this.regular, color: opts.color ?? C.ink });
  }

  // ---- pages -----------------------------------------------------------------
  newPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    // Thin brand bar along the top edge.
    this.page.drawRectangle({ x: 0, y: PAGE_H - 4, width: PAGE_W, height: 4, color: C.brand });
    this.y = PAGE_H - MARGIN_TOP;
  }

  /** Start a new page when fewer than `needed` points remain. Returns true when it did. */
  ensure(needed: number): boolean {
    if (this.y - needed >= MARGIN_BOTTOM) return false;
    this.newPage();
    return true;
  }

  gap(points: number) {
    this.y -= points;
  }

  // ---- blocks ----------------------------------------------------------------
  header(spec: PdfDocumentSpec) {
    this.text(this.clean(spec.appName).toUpperCase(), MARGIN_X, this.y, SMALL + 0.5, { font: this.bold, color: C.brand });
    this.gap(24);
    this.text(this.clean(spec.title), MARGIN_X, this.y, 20, { font: this.bold });
    this.gap(22);

    // Meta facts in two columns.
    const colW = CONTENT_W / 2;
    spec.meta.forEach(([label, value], i) => {
      const x = MARGIN_X + (i % 2) * colW;
      if (i % 2 === 0 && i > 0) this.gap(26);
      this.text(this.clean(label).toUpperCase(), x, this.y, SMALL - 0.5, { font: this.bold, color: C.muted });
      this.text(this.fit(this.clean(value), colW - 12, BODY + 0.5), x, this.y - 12, BODY + 0.5);
    });
    this.gap(28);
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_W - MARGIN_X, y: this.y }, thickness: 0.75, color: C.rule });
    this.gap(22);
  }

  sectionTitle(title: string) {
    this.text(this.clean(title), MARGIN_X, this.y, 11.5, { font: this.bold, color: C.brandDeep });
    this.gap(14);
  }

  summary(block: Extract<PdfBlock, { type: "summary" }>) {
    const rowH = BODY * LINE + CELL_PAD_Y * 2;
    this.ensure((block.title ? 20 : 0) + rowH * Math.min(block.rows.length, 3));
    if (block.title) this.sectionTitle(block.title);
    for (const row of block.rows) {
      if (this.ensure(rowH)) this.sectionTitle(`${block.title ?? "Summary"} (continued)`);
      const font = row.emphasis ? this.bold : this.regular;
      const top = this.y;
      if (row.emphasis) {
        this.page.drawRectangle({ x: MARGIN_X, y: top - rowH + 3, width: CONTENT_W, height: rowH, color: C.headBg });
      }
      const baseline = top - CELL_PAD_Y - BODY + 2;
      const value = this.clean(row.value);
      const valueW = this.width(value, BODY, font);
      this.text(this.fit(this.clean(row.label), CONTENT_W - valueW - CELL_PAD_X * 4, BODY, font), MARGIN_X + CELL_PAD_X, baseline, BODY, { font });
      const color = row.tone === "income" ? C.income : row.tone === "expense" ? C.expense : C.ink;
      this.text(value, PAGE_W - MARGIN_X - CELL_PAD_X - valueW, baseline, BODY, { font, color });
      this.y -= rowH;
      if (!row.emphasis) {
        this.page.drawLine({ start: { x: MARGIN_X, y: this.y + 3 }, end: { x: PAGE_W - MARGIN_X, y: this.y + 3 }, thickness: 0.5, color: C.rule });
      }
    }
    this.gap(18);
  }

  table(block: Extract<PdfBlock, { type: "table" }>) {
    const total = block.columns.reduce((s, c) => s + c.width, 0);
    const widths = block.columns.map((c) => (c.width / total) * CONTENT_W);
    const xs = widths.map((_, i) => MARGIN_X + widths.slice(0, i).reduce((s, w) => s + w, 0));
    const headH = SMALL * LINE + CELL_PAD_Y * 2;
    const lineH = BODY * LINE;

    const drawHead = () => {
      this.page.drawRectangle({ x: MARGIN_X, y: this.y - headH, width: CONTENT_W, height: headH, color: C.headBg });
      block.columns.forEach((col, i) => {
        const label = this.fit(this.clean(col.header).toUpperCase(), widths[i]! - CELL_PAD_X * 2, SMALL, this.bold);
        const w = this.width(label, SMALL, this.bold);
        const x = col.align === "right" ? xs[i]! + widths[i]! - CELL_PAD_X - w : xs[i]! + CELL_PAD_X;
        this.text(label, x, this.y - CELL_PAD_Y - SMALL + 1.5, SMALL, { font: this.bold, color: C.muted });
      });
      this.y -= headH;
    };

    this.ensure((block.title ? 20 : 0) + headH + lineH * 3 + CELL_PAD_Y * 2);
    if (block.title) this.sectionTitle(block.title);
    drawHead();

    if (block.rows.length === 0) {
      this.gap(6);
      this.text(this.clean(block.empty ?? "Nothing to show for this period."), MARGIN_X + CELL_PAD_X, this.y - BODY, BODY, { color: C.muted });
      this.gap(BODY + 22);
      return;
    }

    block.rows.forEach((row, r) => {
      const font = row.emphasis ? this.bold : this.regular;
      const lines = block.columns.map((col, i) => {
        const value = this.clean(row.cells[i] ?? "");
        const max = widths[i]! - CELL_PAD_X * 2;
        return col.align === "right" ? [this.fit(value, max, BODY, font)] : this.wrap(value, max, BODY, font);
      });
      const rowH = Math.max(...lines.map((l) => l.length)) * lineH + CELL_PAD_Y * 2;

      if (this.ensure(rowH)) {
        if (block.title) this.sectionTitle(`${block.title} (continued)`);
        drawHead();
      }

      if (row.emphasis) {
        this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_W - MARGIN_X, y: this.y }, thickness: 1, color: C.ink });
      } else if (r % 2 === 1) {
        this.page.drawRectangle({ x: MARGIN_X, y: this.y - rowH, width: CONTENT_W, height: rowH, color: C.zebra });
      }
      const color = row.muted ? C.faint : C.ink;
      lines.forEach((cellLines, i) => {
        cellLines.forEach((line, l) => {
          const baseline = this.y - CELL_PAD_Y - BODY + 1.5 - l * lineH;
          const w = this.width(line, BODY, font);
          const x = block.columns[i]!.align === "right" ? xs[i]! + widths[i]! - CELL_PAD_X - w : xs[i]! + CELL_PAD_X;
          this.text(line, x, baseline, BODY, { font, color });
        });
      });
      this.y -= rowH;
    });
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_W - MARGIN_X, y: this.y }, thickness: 0.5, color: C.rule });
    this.gap(22);
  }

  note(text: string) {
    const lines = this.wrap(this.clean(text), CONTENT_W, SMALL + 0.5, this.regular, 6);
    this.ensure(lines.length * (SMALL + 0.5) * LINE + 8);
    for (const line of lines) {
      this.text(line, MARGIN_X, this.y - SMALL, SMALL + 0.5, { color: C.muted });
      this.y -= (SMALL + 0.5) * LINE;
    }
    this.gap(12);
  }

  /** Footer on every page, once the page count is known. */
  footers(left: string) {
    const pages = this.doc.getPages();
    const label = this.clean(left);
    pages.forEach((page, i) => {
      const y = MARGIN_BOTTOM - 26;
      page.drawLine({ start: { x: MARGIN_X, y: y + 12 }, end: { x: PAGE_W - MARGIN_X, y: y + 12 }, thickness: 0.5, color: C.rule });
      const right = `Page ${i + 1} of ${pages.length}`;
      const rightW = this.width(right, SMALL);
      page.drawText(this.fit(label, CONTENT_W - rightW - 16, SMALL), { x: MARGIN_X, y, size: SMALL, font: this.regular, color: C.muted });
      page.drawText(right, { x: PAGE_W - MARGIN_X - rightW, y, size: SMALL, font: this.regular, color: C.muted });
    });
  }
}

/** Render a report document to PDF bytes. */
export async function renderPdf(spec: PdfDocumentSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [regular, bold] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
  const w = new Writer(doc, regular, bold);

  w.header(spec);
  for (const block of spec.blocks) {
    if (block.type === "summary") w.summary(block);
    else if (block.type === "table") w.table(block);
    else w.note(block.text);
  }
  if (spec.footnote) w.note(spec.footnote);

  const ledger = spec.meta.find(([k]) => k === "Ledger")?.[1];
  w.footers([spec.appName, spec.title, ledger].filter(Boolean).join(" · "));

  doc.setTitle(w.clean(`${spec.title}${ledger ? ` - ${ledger}` : ""}`));
  doc.setCreator(w.clean(spec.appName));
  doc.setProducer(w.clean(spec.appName));
  return doc.save();
}

/** Safe ASCII download name, as for CSV but ending in .pdf. */
export function pdfFilename(parts: string[]): string {
  return csvFilename(parts).replace(/\.csv$/, ".pdf");
}
