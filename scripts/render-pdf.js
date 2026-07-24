const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");

function resolvePdfFont() {
  const candidates = [
    process.env.LAMBOO_PDF_FONT ? { file: process.env.LAMBOO_PDF_FONT, family: process.env.LAMBOO_PDF_FONT_FAMILY || "" } : null,
    { file: path.resolve(__dirname, "..", "assets", "fonts", "NotoSansCJKsc-Regular.otf"), family: "" },
    { file: "C:\\Windows\\Fonts\\simhei.ttf", family: "" },
    { file: "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", family: "NotoSansCJKsc-Regular" },
    { file: "/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf", family: "" },
  ].filter(Boolean);
  const font = candidates.find((candidate) => fs.existsSync(candidate.file));
  if (!font) throw new Error("No readable Simplified Chinese PDF font is installed");
  return font;
}

function registerFont(doc, font) {
  if (font.family) doc.registerFont("LambooCJK", font.file, font.family);
  else doc.registerFont("LambooCJK", font.file);
  return "LambooCJK";
}

function renderLine(doc, value) {
  const line = String(value || "").trim();
  if (!line) return;
  const heading = line.match(/^(#{1,6})\s+(.+)$/);
  if (heading) {
    const level = heading[1].length;
    const fontSize = level === 1 ? 16 : level === 2 ? 13.5 : 11.5;
    doc.moveDown(level <= 2 ? 0.35 : 0.2).fillColor("#0f172a").fontSize(fontSize).text(heading[2], {
      lineGap: 3,
      paragraphGap: level <= 2 ? 5 : 3,
    });
    return;
  }
  const isBullet = line.startsWith("- ");
  doc.fillColor("#334155").fontSize(10.5).text(line, {
    indent: isBullet ? 12 : 0,
    lineGap: 4,
    paragraphGap: 5,
  });
}

function renderPdf(payload) {
  fs.mkdirSync(path.dirname(payload.outputPath), { recursive: true });
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 58, right: 58, bottom: 58, left: 58 },
    bufferPages: true,
    info: {
      Title: String(payload.title || "交付文档"),
      Author: "lamboo 科技",
      Creator: "lamboo PDF renderer",
    },
  });
  const output = fs.createWriteStream(payload.outputPath);
  doc.pipe(output);
  const fontName = registerFont(doc, resolvePdfFont());
  doc.font(fontName);

  doc.fillColor("#0f172a").fontSize(20).text(String(payload.title || "交付文档"), { lineGap: 6 });
  doc.moveDown(0.35).strokeColor("#2563eb").lineWidth(2).moveTo(58, doc.y).lineTo(537, doc.y).stroke();
  doc.moveDown(0.8);
  const title = String(payload.title || "交付文档").trim();
  const lines = Array.isArray(payload.lines) ? payload.lines.slice() : [];
  if (String(lines[0] || "").replace(/^#\s+/, "").trim() === title) lines.shift();
  for (const line of lines) renderLine(doc, line);

  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    if (payload.watermark) {
      doc.save();
      doc.opacity(0.07).fillColor("#64748b").fontSize(44).rotate(-32, { origin: [297, 421] });
      doc.text(String(payload.watermark), 95, 390, { width: 405, align: "center" });
      doc.restore();
    }
    doc.opacity(1).fillColor("#94a3b8").fontSize(8.5);
    const previousBottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.text(`lamboo 科技  |  ${index - range.start + 1} / ${range.count}`, 58, 808, {
      width: 479,
      height: 12,
      align: "center",
      lineBreak: false,
    });
    doc.page.margins.bottom = previousBottomMargin;
  }
  doc.end();
}

const payloadPath = process.argv[2];
if (!payloadPath) throw new Error("PDF renderer payload path is required");
renderPdf(JSON.parse(fs.readFileSync(payloadPath, "utf8")));
