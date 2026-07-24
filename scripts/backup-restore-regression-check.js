const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const archiveScript = path.join(__dirname, "encrypted-backup-archive.js");
const backupScript = fs.readFileSync(path.join(root, "ops", "backup", "backup-lamboo.sh"), "utf8");
const restoreScript = fs.readFileSync(path.join(root, "ops", "backup", "restore-drill-lamboo.sh"), "utf8");

assert.match(backupScript, /pg_dump/);
assert.match(backupScript, /sha256sum/);
assert.match(backupScript, /run_archive_tool encrypt/);
assert.match(backupScript, /LAMBOO_BACKUP_PASSPHRASE_FILE/);
assert.match(backupScript, /LAMBOO_ROOT_DIR/);
assert.match(backupScript, /images -q app/);
assert.match(restoreScript, /pg_restore/);
assert.match(restoreScript, /createdb/);
assert.match(restoreScript, /dropdb/);
assert.match(restoreScript, /root_control_states/);
assert.match(restoreScript, /account_workspaces/);
assert.match(restoreScript, /LAMBOO_ROOT_DIR/);
assert.match(restoreScript, /images -q app/);
assert.doesNotMatch(restoreScript, /pg_restore[^\n]+lamboo_customer_service/, "the drill must never restore into the production database");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lamboo-backup-crypto-"));
try {
  const source = path.join(directory, "source.tar");
  const encrypted = path.join(directory, "source.tar.gcm");
  const restored = path.join(directory, "restored.tar");
  const tampered = path.join(directory, "tampered.tar.gcm");
  const rejected = path.join(directory, "rejected.tar");
  const passphrase = path.join(directory, "passphrase");
  const payload = Buffer.concat([Buffer.from("lamboo-backup-regression\n"), Buffer.alloc(256 * 1024, 0x5a)]);
  fs.writeFileSync(source, payload);
  fs.writeFileSync(passphrase, "regression-only-backup-passphrase\n", { mode: 0o600 });

  let result = spawnSync(process.execPath, [archiveScript, "encrypt", source, encrypted, passphrase], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.notDeepEqual(fs.readFileSync(encrypted).subarray(0, 32), payload.subarray(0, 32));
  result = spawnSync(process.execPath, [archiveScript, "decrypt", encrypted, restored, passphrase], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readFileSync(restored), payload);

  const corrupted = fs.readFileSync(encrypted);
  corrupted[Math.floor(corrupted.length / 2)] ^= 0xff;
  fs.writeFileSync(tampered, corrupted);
  result = spawnSync(process.execPath, [archiveScript, "decrypt", tampered, rejected, passphrase], { encoding: "utf8" });
  assert.notEqual(result.status, 0, "AES-GCM must reject a modified backup");
  assert.equal(fs.existsSync(rejected), false, "a failed authentication must not leave plaintext output");

  console.log("backup restore regression passed", {
    aes256gcmRoundTrip: true,
    tamperRejected: true,
    temporaryDatabaseDrill: true,
  });
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}
