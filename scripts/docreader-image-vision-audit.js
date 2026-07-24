const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const {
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

function makeImageFixture() {
  fs.mkdirSync(fixturesDir, { recursive: true });
  const filePath = path.join(fixturesDir, "banana-vision-ocr.png");
  const py = [
    "from PIL import Image, ImageDraw, ImageFont",
    "img = Image.new('RGB', (760, 420), 'white')",
    "draw = ImageDraw.Draw(img)",
    "draw.rounded_rectangle((30, 30, 730, 390), radius=28, outline=(20, 80, 160), width=5, fill=(248, 250, 252))",
    "draw.ellipse((90, 110, 410, 280), fill=(250, 204, 21), outline=(161, 98, 7), width=6)",
    "draw.arc((130, 70, 470, 310), 18, 154, fill=(161, 98, 7), width=10)",
    "draw.text((460, 105), 'BANANA', fill=(15, 23, 42))",
    "draw.text((460, 170), 'INVOICE 42', fill=(15, 23, 42))",
    "draw.text((460, 235), 'Visible text test', fill=(71, 85, 105))",
    `img.save(r'''${filePath}''')`,
  ].join("\n");
  const localPython = process.platform === "win32"
    ? path.join(root, ".venv", "Scripts", "python.exe")
    : path.join(root, ".venv", "bin", "python");
  const pythonCommand = process.env.PYTHON_EXECUTABLE
    || process.env.PYTHON_BIN
    || (fs.existsSync(localPython) ? localPython : "")
    || (process.platform === "win32" ? "python" : "python3");
  const result = spawnSync(pythonCommand, ["-c", py], { encoding: "utf8" });
  assert(result.status === 0 && fs.existsSync(filePath), "failed to create image fixture with Python/Pillow", {
    pythonCommand,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  return filePath;
}

async function main() {
  process.env.DOC_VISION_OCR_MOCK = process.env.DOC_VISION_OCR_MOCK || "1";
  const data = {
    attachments: [],
    documentSources: [],
    profile: {
      watermark: { enabled: false, text: "" },
    },
  };
  const imagePath = makeImageFixture();
  const attachment = storeAttachmentBuffer(data, {
    buffer: fs.readFileSync(imagePath),
    name: "banana-vision-ocr.png",
    type: "image/png",
    origin: "audit",
    source: "image-vision-audit",
  });
  const source = normalizeDocumentSource(await indexAttachmentAsDocumentSource(data, attachment, {
    origin: "audit",
    allowVision: true,
  }));
  assert(source.status === "parsed", "image source should be parsed by vision model", source);
  assert(source.textLength > 0, "image source should contain extracted text", source);
  assert(/banana|invoice|42/i.test(source.textPreview), "vision output should include visible image text", {
    preview: source.textPreview,
  });
  const retrieved = retrieveDocumentChunks(data, "what is in this image banana invoice visible text", {
    attachmentIds: [attachment.id],
    limit: 5,
  });
  assert(retrieved.length > 0, "image chunks should be retrievable");

  const mission = {
    id: `mission_image_audit_${Date.now()}`,
    title: "Image vision audit",
    goal: "identify the uploaded image and extract visible text",
    founderInput: "这张图片是什么，并提取图中的文字",
    domain: "document_intelligence",
    attachments: [attachment],
  };
  const document = await generateDocumentIntelligenceFiles(mission, data);
  mission.codeArtifact = { document };
  const qa = buildDocumentQaArtifact(mission);
  assert(qa.documentValidation.passed, "QA validation should pass for image document intelligence", qa.documentValidation);

  console.log(JSON.stringify({
    ok: true,
    source: {
      name: source.name,
      kind: source.kind,
      parser: source.parser,
      status: source.status,
      textPreview: source.textPreview.slice(0, 500),
    },
    retrieval: retrieved.map((item) => ({
      citation: item.chunk.citation,
      channels: item.channels,
      score: Number(item.score.toFixed(3)),
    })),
    delivery: {
      markdownPath: document.markdownPath,
      pdfPath: document.pdfPath,
      qaPassed: qa.documentValidation.passed,
    },
  }, null, 2));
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
