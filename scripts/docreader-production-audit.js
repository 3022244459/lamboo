const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");
const JSZip = require("jszip");

const {
  parseFetchedEmail,
  storeAttachmentBuffer,
  indexAttachmentAsDocumentSource,
  retrieveDocumentChunks,
  generateDocumentIntelligenceFiles,
  buildDocumentQaArtifact,
  normalizeDocumentSource,
} = require("../server");

const root = path.resolve(__dirname, "..");
const fixturesDir = path.join(root, "data", "audit-fixtures");

function assert(condition, message, details = {}) {
  if (!condition) {
    const error = new Error(message);
    error.details = details;
    throw error;
  }
}

function readIfExists(filePath, label) {
  assert(fs.existsSync(filePath), `${label} fixture is missing`, { filePath });
  return fs.readFileSync(filePath);
}

function makeXlsxFixture() {
  fs.mkdirSync(fixturesDir, { recursive: true });
  const filePath = path.join(fixturesDir, "merchant-risk-sample.xlsx");
  const wb = XLSX.utils.book_new();
  const rows = [
    ["merchant", "refundRate", "badReviews", "unfollowedLeads", "amount", "owner"],
    ["A-store", 0.18, 4, 7, 12800, "Liu"],
    ["B-store", 0.03, 0, 1, 2980, "Chen"],
    ["C-store", 0.27, 9, 12, 5600, "Wang"],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "merchant_risk");
  XLSX.writeFile(wb, filePath);
  return filePath;
}

function makeCsvFixture() {
  fs.mkdirSync(fixturesDir, { recursive: true });
  const filePath = path.join(fixturesDir, "pricing-risk-sample.csv");
  fs.writeFileSync(
    filePath,
    [
      "item,quotedPrice,cost,margin,owner",
      "course package,2999,1800,1199,ops",
      "agent setup,15000,4200,10800,ceo",
    ].join("\n"),
    "utf8",
  );
  return filePath;
}

async function makePptxFixture() {
  fs.mkdirSync(fixturesDir, { recursive: true });
  const filePath = path.join(fixturesDir, "agent-delivery-brief.pptx");
  const zip = new JSZip();
  zip.file("[Content_Types].xml", [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>',
    '<Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>',
    "</Types>",
  ].join(""));
  zip.file("ppt/slides/slide1.xml", [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">',
    "<p:cSld><p:spTree><p:sp><p:txBody>",
    "<a:p><a:r><a:t>AI Native Delivery Platform</a:t></a:r></a:p>",
    "<a:p><a:r><a:t>CEO Mission Plan routes work to Design, Code, QA, and Craft.</a:t></a:r></a:p>",
    "</p:txBody></p:sp></p:spTree></p:cSld>",
    "</p:sld>",
  ].join(""));
  zip.file("ppt/slides/slide2.xml", [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">',
    "<p:cSld><p:spTree><p:sp><p:txBody>",
    "<a:p><a:r><a:t>Owner-visible output: one screen summary, citations, and blocked configuration.</a:t></a:r></a:p>",
    "<a:p><a:r><a:t>Regression target: PPTX parsing must be traceable by slide number.</a:t></a:r></a:p>",
    "</p:txBody></p:sp></p:spTree></p:cSld>",
    "</p:sld>",
  ].join(""));
  fs.writeFileSync(filePath, await zip.generateAsync({ type: "nodebuffer" }));
  return filePath;
}

function makeEmailRawWithAttachment(contentBuffer) {
  const boundary = "----codex-docreader-audit";
  return [
    "From: Client <client@example.com>",
    "To: CEO <ceo@example.com>",
    "Subject: Attached pricing risk table",
    "Message-ID: <docreader-audit@example.com>",
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary=\"${boundary}\"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Please review the attached CSV and summarize price risks.",
    `--${boundary}`,
    "Content-Type: text/csv; name=\"email-pricing-risk.csv\"",
    "Content-Transfer-Encoding: base64",
    "Content-Disposition: attachment; filename=\"email-pricing-risk.csv\"",
    "",
    contentBuffer.toString("base64"),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

async function addAttachment(data, filePath, type, origin = "audit") {
  const attachment = storeAttachmentBuffer(data, {
    buffer: fs.readFileSync(filePath),
    name: path.basename(filePath),
    type,
    origin,
    source: origin,
  });
  const source = await indexAttachmentAsDocumentSource(data, attachment, { origin, allowVision: false });
  return { attachment, source: normalizeDocumentSource(source) };
}

async function main() {
  delete process.env.DEEPSEEK_API_KEY;

  const data = {
    attachments: [],
    documentSources: [],
    profile: {
      watermark: { enabled: false, text: "" },
    },
  };

  const pdfPath = path.resolve(root, "..", "resume-danzeng-luobu.pdf");
  const docxPath = path.join(root, "data", "uploads", "file_b57ba890-fde-技术补充.docx");
  const xlsxPath = makeXlsxFixture();
  const csvPath = makeCsvFixture();
  const pptxPath = await makePptxFixture();

  const pdf = await addAttachment(data, pdfPath, "application/pdf");
  const docx = await addAttachment(data, docxPath, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const xlsx = await addAttachment(data, xlsxPath, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const csv = await addAttachment(data, csvPath, "text/csv");
  const pptx = await addAttachment(data, pptxPath, "application/vnd.openxmlformats-officedocument.presentationml.presentation");

  const sources = [pdf.source, docx.source, xlsx.source, csv.source, pptx.source];
  for (const source of sources) {
    assert(source.status === "parsed", "document source should be parsed", source);
    assert(source.textLength > 0, "document source should contain text", source);
    assert(source.chunkCount > 0, "document source should contain chunks", source);
    assert(source.blocks.length > 0, "document source should contain blocks", source);
  }
  assert(xlsx.source.tables.length > 0, "xlsx should preserve table metadata", xlsx.source);
  assert(pptx.source.kind === "pptx", "pptx should be detected as presentation", pptx.source);
  assert(pptx.source.parser === "pptx-jszip", "pptx should use the JSZip slide parser", pptx.source);
  assert(/CEO Mission Plan/.test(pptx.source.textPreview), "pptx should extract slide text", pptx.source);

  const retrieved = retrieveDocumentChunks(data, "table price amount refund merchant risk mission plan pptx slide", { limit: 8 });
  assert(retrieved.length > 0, "retrieval should return chunks");
  assert(retrieved.some((item) => (item.channels || []).includes("bm25") || (item.channels || []).includes("semantic")), "retrieval should expose lexical/semantic recall channels", retrieved.map((item) => item.channels));
  assert(retrieved.some((item) => (item.channels || []).includes("vector")), "retrieval should expose vector recall channel", retrieved.map((item) => item.channels));
  assert(retrieved.some((item) => item.chunk.pageStart >= 1), "retrieval should expose page-level citation data", retrieved.map((item) => item.chunk));
  assert(retrieved.some((item) => item.chunk.traceability === "table" || (item.chunk.tableIds || []).length), "table recall should keep table traceability", retrieved.map((item) => item.chunk));

  const rawEmail = makeEmailRawWithAttachment(readIfExists(csvPath, "CSV"));
  const email = await parseFetchedEmail("1001", rawEmail);
  assert(email.attachmentCount === 1, "email parser should extract one attachment", email);
  const emailAttachment = storeAttachmentBuffer(data, {
    buffer: email.attachments[0].content,
    name: email.attachments[0].fileName,
    type: email.attachments[0].contentType,
    origin: "email",
    source: "audit-imap",
    sourceMessageId: email.externalId,
    inboxItemId: "inbox_audit",
  });
  const emailSource = await indexAttachmentAsDocumentSource(data, emailAttachment, { origin: "email", allowVision: false });
  assert(emailSource.status === "parsed", "email attachment should be saved and parsed", emailSource);

  const mission = {
    id: `mission_doc_audit_${Date.now()}`,
    title: "Document Intelligence audit",
    goal: "read uploaded documents and summarize table risks with citations",
    founderInput: "read uploaded documents, summarize price and refund risks, cite pages and tables",
    domain: "document_intelligence",
    attachments: [pdf.attachment, docx.attachment, xlsx.attachment, csv.attachment, pptx.attachment, emailAttachment],
  };

  const document = await generateDocumentIntelligenceFiles(mission, data);
  mission.codeArtifact = { document };
  const qa = buildDocumentQaArtifact(mission);
  assert(qa.documentValidation.passed, "QA validation should pass", qa.documentValidation);
  assert(qa.documentValidation.pageTraceabilityOk, "QA should require page traceability", qa.documentValidation);
  assert(qa.documentValidation.multiRecallOk, "QA should require recall channels", qa.documentValidation);

  const report = {
    ok: true,
    checkedAt: new Date().toISOString(),
    sources: sources.map((source) => ({
      name: source.name,
      kind: source.kind,
      parser: source.parser,
      textLength: source.textLength,
      blockCount: source.blocks.length,
      tableCount: source.tables.length,
      chunkCount: source.chunkCount,
      traceability: source.tables.length ? "page+table" : "page",
    })),
    emailAttachment: {
      subject: email.subject,
      attachmentCount: email.attachmentCount,
      parsedStatus: emailSource.status,
      textLength: emailSource.textLength,
    },
    retrieval: retrieved.slice(0, 5).map((item) => ({
      citation: item.chunk.citation,
      traceability: item.chunk.traceability,
      channels: item.channels,
      score: Number(item.score.toFixed(3)),
    })),
    delivery: {
      markdownPath: document.markdownPath,
      pdfPath: document.pdfPath,
      manifestPath: document.manifestPath,
      qaPassed: qa.documentValidation.passed,
    },
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    message: error.message,
    details: error.details || {},
    stack: error.stack,
  }, null, 2));
  process.exit(1);
});
