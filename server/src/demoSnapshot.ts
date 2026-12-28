// Saves the public demo's data (web/src/demo/demo-data.json) from your last local collection.
// Run: npm run demo:snapshot   (start the server and click Run collector first)
import { mkdir, writeFile } from "node:fs/promises";
import { loadCollected } from "./jobCache.js";
import { buildDemoData, demoStats } from "./demoData.js";

async function main() {
  const collected = await loadCollected(Number.MAX_SAFE_INTEGER);
  if (!collected) throw new Error("No saved collection. Start the server and click Run collector first.");
  const data = await buildDemoData(collected);
  const out = new URL("../../web/src/demo/demo-data.json", import.meta.url);
  await mkdir(new URL("./", out), { recursive: true });
  await writeFile(out, JSON.stringify(data));
  const { jobs, companies } = demoStats(data);
  console.log(`Demo data: ${jobs} jobs from ${companies} companies, ${Math.round(JSON.stringify(data).length / 1024)} KB -> web/src/demo/demo-data.json`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
