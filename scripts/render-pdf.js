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
  if (/^[^：]{1,16}：$/.test(line)) {
    doc.moveDown(0.25).fillColor("#0f172a").fontSize(12.5).text(line, { lineGap: 3 });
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
  for (const line of payload.lines || []) renderLine(doc, line);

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
    doc.text(`lamboo 科技  |  ${index - range.start + 1} / ${range.count}`, 58, 806, { width: 479, align: "center", lineBreak: false });
  }
  doc.end();
}

const payloadPath = process.argv[2];
if (!payloadPath) throw new Error("PDF renderer payload path is required");
renderPdf(JSON.parse(fs.readFileSync(payloadPath, "utf8")));
