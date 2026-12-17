import "dotenv/config";
import { z } from "zod";

const environment = z.object({
  SYNCDOC_API_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  SYNCDOC_WEB_ORIGIN: z.string().url().default("http://localhost:5174"),
  SYNCDOC_MONGODB_URI: z.string().url().default("mongodb://127.0.0.1:27017/syncdoc"),
});

const parsed = environment.safeParse(process.env);
if (!parsed.success) throw new Error(`Invalid SyncDoc configuration: ${parsed.error.message}`);

export const config = parsed.data;
