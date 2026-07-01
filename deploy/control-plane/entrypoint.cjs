const {
  assertProductionCloudConfig,
  createCloudStorage,
} = require("../../cloud-control-plane/storage");

async function main() {
  assertProductionCloudConfig(process.env);
  const storage = createCloudStorage(process.env);
  try {
    const health = await storage.health();
    console.log(JSON.stringify({
      ok: true,
      service: "lamboo-cloud-control-plane",
      startup: "schema-ready",
      storage: health,
    }));
  } finally {
    await storage.close();
  }

  const { server } = require("../../cloud-control-plane/server");
  const host = process.env.CLOUD_CONTROL_PLANE_HOST || "0.0.0.0";
  const port = Number(process.env.CLOUD_CONTROL_PLANE_PORT || 4180);
  server.listen(port, host, () => {
    console.log(`lamboo cloud control plane listening on http://${host}:${port}`);
  });
}

main().catch((error) => {
  console.error(error.message || error);
  if (error.details) console.error(JSON.stringify(error.details));
  process.exit(1);
});
