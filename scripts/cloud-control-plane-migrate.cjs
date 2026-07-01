const {
  assertProductionCloudConfig,
  cloudStorageMode,
  createCloudStorage,
} = require("../cloud-control-plane/storage");

async function main() {
  const allowDev = process.argv.includes("--allow-dev");
  if (!allowDev) {
    assertProductionCloudConfig(process.env);
  }
  const mode = cloudStorageMode(process.env);
  if (mode !== "postgres" && !allowDev) {
    const error = new Error("cloud:migrate requires CLOUD_CONTROL_PLANE_STORAGE=postgres");
    error.code = "CLOUD_MIGRATION_REQUIRES_POSTGRES";
    throw error;
  }
  const storage = createCloudStorage(process.env);
  try {
    const health = await storage.health();
    console.log(JSON.stringify({
      ok: true,
      service: "lamboo-cloud-control-plane",
      migration: "schema-ready",
      storage: health,
    }, null, 2));
  } finally {
    await storage.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  if (error.details) console.error(JSON.stringify(error.details, null, 2));
  process.exit(1);
});
