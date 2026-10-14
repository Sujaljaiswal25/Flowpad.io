import express, { type Express } from "express";

export function createApp(): Express {
  const app = express();

  app.get("/api/v1/health", (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}
