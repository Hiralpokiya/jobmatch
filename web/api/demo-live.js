// Vercel serverless function: GET /api/demo-live  (time limit set in vercel.json: 60 s)
// Runs JobMatch's collector (bundled in ./_collector.mjs) and returns fresh demo data.
// Vercel's CDN caches the answer for 10 minutes, so however many people visit,
// the job boards are asked at most about once every 10 minutes (that's the rate limit).
import { liveDemo } from "./_collector.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "GET only" });
  }
  const keys = process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY
    ? { appId: process.env.ADZUNA_APP_ID, appKey: process.env.ADZUNA_APP_KEY }
    : null;
  try {
    const data = await liveDemo({ adzuna: keys, budgetMs: 40_000 });
    // CDN: fresh for 10 min; after that, serve the old copy instantly while refreshing in the background.
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
    return res.status(200).json(data);
  } catch (err) {
    // The site falls back to its built-in snapshot when this fails.
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: err instanceof Error ? err.message : "Collection failed" });
  }
}
