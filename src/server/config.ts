import "dotenv/config";
import { z } from "zod";

const optionalUrl = z.string().url().optional();

const schema = z.object({
  BOT_TOKEN: z.string().min(20).optional(),
  CHANNEL_ID: z.string().min(1).default("@your_channel"),
  CHANNEL_URL: optionalUrl.default("https://t.me/your_channel"),
  APP_BASE_URL: z
    .string()
    .url()
    .default("http://localhost:5173")
    .transform((value) => value.replace(/\/+$/, "")),
  TON_NETWORK: z.enum(["mainnet", "testnet"]).default("mainnet"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATA_FILE: z.string().default("./data/users.json"),
  ALLOW_DEMO_AUTH: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true")
});

export const config = schema.parse(process.env);
