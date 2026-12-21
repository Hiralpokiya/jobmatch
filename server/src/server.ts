// Express API. Week 2 adds /api/jobs backed by Postgres + pgvector.
import express from "express";

export const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, () => console.log(`API on http://localhost:${port}`));
}
