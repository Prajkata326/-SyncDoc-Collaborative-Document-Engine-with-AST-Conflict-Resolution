import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { config } from "./config.js";
import { documentRouter } from "./documents/routes.js";
import { attachCollaboration } from "./collaboration/server.js";

const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: config.SYNCDOC_WEB_ORIGIN, methods: ["GET", "POST", "PUT"], allowedHeaders: ["Content-Type"] }));
app.use(express.json({ limit: "256kb", strict: true }));
app.get("/api/health", (_req, res) => res.json({ status: mongoose.connection.readyState === 1 ? "ready" : "not_ready" }));
app.use("/api/documents", documentRouter);
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof mongoose.Error.ValidationError) return res.status(400).json({ error: "Document structure is invalid", details: Object.values(error.errors).map((issue) => issue.message) });
  if (error instanceof mongoose.Error.CastError) return res.status(400).json({ error: "Invalid document data" });
  console.error("SyncDoc request failed", error instanceof Error ? error.name : "UnknownError");
  return res.status(500).json({ error: "Internal server error" });
});

async function start() {
  await mongoose.connect(config.SYNCDOC_MONGODB_URI);
  const server = app.listen(config.SYNCDOC_API_PORT, "127.0.0.1", () => {
    console.log(`SyncDoc API listening on http://127.0.0.1:${config.SYNCDOC_API_PORT}`);
  });
  const collaboration = attachCollaboration(server);
  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; closing SyncDoc`);
    void collaboration.close().finally(() => {
      server.close(() => void mongoose.disconnect().finally(() => process.exit(0)));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void start().catch((error: unknown) => {
  console.error("SyncDoc could not start", error instanceof Error ? error.name : "UnknownError");
  process.exitCode = 1;
});
