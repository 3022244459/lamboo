const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");

const MAGIC = Buffer.from("LAMBOO1\0", "ascii");
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + SALT_BYTES + IV_BYTES;

function readPassphrase(filePath) {
  const passphrase = fs.readFileSync(filePath, "utf8").replace(/[\r\n]+$/, "");
  if (passphrase.length < 16) throw new Error("Backup passphrase must contain at least 16 characters.");
  return passphrase;
}

function deriveKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

function temporaryPath(outputPath) {
  return `${outputPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
}

async function encrypt(inputPath, outputPath, passphraseFile) {
  const passphrase = readPassphrase(passphraseFile);
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const header = Buffer.concat([MAGIC, salt, iv]);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  cipher.setAAD(header);
  const target = temporaryPath(outputPath);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  try {
    fs.writeFileSync(target, header, { mode: 0o600 });
    await pipeline(
      fs.createReadStream(inputPath),
      cipher,
      fs.createWriteStream(target, { flags: "a", mode: 0o600 }),
    );
    fs.appendFileSync(target, cipher.getAuthTag());
    fs.chmodSync(target, 0o600);
    fs.renameSync(target, outputPath);
    return { ok: true, mode: "encrypt", bytes: fs.statSync(outputPath).size };
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error;
  }
}

async function decrypt(inputPath, outputPath, passphraseFile) {
  const size = fs.statSync(inputPath).size;
  if (size <= HEADER_BYTES + TAG_BYTES) throw new Error("Encrypted backup is truncated.");
  const descriptor = fs.openSync(inputPath, "r");
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    fs.readSync(descriptor, header, 0, HEADER_BYTES, 0);
    fs.readSync(descriptor, tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    fs.closeSync(descriptor);
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Encrypted backup header is invalid.");
  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
  const iv = header.subarray(MAGIC.length + SALT_BYTES, HEADER_BYTES);
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(readPassphrase(passphraseFile), salt), iv);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const target = temporaryPath(outputPath);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  try {
    await pipeline(
      fs.createReadStream(inputPath, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
      decipher,
      fs.createWriteStream(target, { mode: 0o600 }),
    );
    fs.chmodSync(target, 0o600);
    fs.renameSync(target, outputPath);
    return { ok: true, mode: "decrypt", bytes: fs.statSync(outputPath).size };
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw new Error(`Backup authentication failed: ${error.message}`);
  }
}

async function main() {
  const [mode, inputPath, outputPath, passphraseFile] = process.argv.slice(2);
  if (!mode || !inputPath || !outputPath || !passphraseFile || !["encrypt", "decrypt"].includes(mode)) {
    throw new Error("Usage: node encrypted-backup-archive.js <encrypt|decrypt> <input> <output> <passphrase-file>");
  }
  const result = mode === "encrypt"
    ? await encrypt(inputPath, outputPath, passphraseFile)
    : await decrypt(inputPath, outputPath, passphraseFile);
  console.log(JSON.stringify(result));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { decrypt, encrypt };
