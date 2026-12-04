import express from "express";
import { resolve } from "node:path";
import { z } from "zod";
import { createBot } from "./bot.js";
import { config } from "./config.js";
import {
  UserStore,
  WalletAlreadyBoundError,
  type UserRecord
} from "./store.js";
import {
  TelegramAuthError,
  validateTelegramInitData,
  type TelegramUser
} from "./telegram-auth.js";

const walletSchema = z.object({
  address: z
    .string()
    .trim()
    .regex(/^(?:-?\d:[0-9a-fA-F]{64}|[A-Za-z0-9_-]{48})$/)
});

const store = new UserStore(config.DATA_FILE);
await store.load();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));

function authenticate(initData: string | undefined): TelegramUser {
  if (config.BOT_TOKEN && initData) {
    return validateTelegramInitData(initData, config.BOT_TOKEN);
  }

  if (config.ALLOW_DEMO_AUTH) {
    return {
      id: 777000,
      first_name: "Demo",
      username: "nft_trip_demo"
    };
  }

  throw new TelegramAuthError("Open NFT TRIP from Telegram");
}

function getInitData(header: string | undefined): string | undefined {
  if (!header?.startsWith("tma ")) return undefined;
  return header.slice(4);
}

function publicProfile(record: UserRecord) {
  return {
    telegramId: record.telegramId,
    firstName: record.firstName,
    username: record.username,
    walletAddress: record.walletAddress,
    subscriptionVerified: Boolean(record.subscriptionVerifiedAt)
  };
}

app.get("/api/health", (_request, response) => {
  response.json({ ok: true });
});

app.get("/api/profile", async (request, response) => {
  try {
    const user = authenticate(getInitData(request.header("authorization")));
    const record = await store.upsertTelegramUser(user);
    response.json(publicProfile(record));
  } catch (error) {
    const message =
      error instanceof TelegramAuthError ? error.message : "Authentication failed";
    response.status(401).json({ error: message });
  }
});

app.post("/api/wallet", async (request, response) => {
  try {
    const user = authenticate(getInitData(request.header("authorization")));
    await store.upsertTelegramUser(user);
    const { address } = walletSchema.parse(request.body);
    const record = await store.bindWallet(user.id, address);
    response.json(publicProfile(record));
  } catch (error) {
    if (error instanceof WalletAlreadyBoundError) {
      response.status(409).json({ error: error.message });
      return;
    }
    if (error instanceof TelegramAuthError) {
      response.status(401).json({ error: error.message });
      return;
    }
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: "TON wallet address is invalid" });
      return;
    }
    console.error("Could not bind wallet", error);
    response.status(500).json({ error: "Could not bind wallet" });
  }
});

app.get("/tonconnect-manifest.json", (_request, response) => {
  response.json({
    url: config.APP_BASE_URL,
    name: "NFT TRIP",
    iconUrl: `${config.APP_BASE_URL}/icon-180.png`,
    termsOfUseUrl: `${config.APP_BASE_URL}/terms`,
    privacyPolicyUrl: `${config.APP_BASE_URL}/privacy`
  });
});

const clientDirectory = resolve(process.cwd(), "dist");
app.use(express.static(clientDirectory));
app.get("/{*path}", (_request, response) => {
  response.sendFile(resolve(clientDirectory, "index.html"));
});

const server = app.listen(config.PORT, () => {
  console.log(`NFT TRIP server listening on port ${config.PORT}`);
});

let bot: ReturnType<typeof createBot> | undefined;
if (config.BOT_TOKEN) {
  bot = createBot({
    token: config.BOT_TOKEN,
    channelId: config.CHANNEL_ID,
    channelUrl: config.CHANNEL_URL,
    appBaseUrl: config.APP_BASE_URL,
    store
  });
  void bot.start({
    onStart: (botInfo) => console.log(`Telegram bot @${botInfo.username} started`)
  });
} else {
  console.warn("BOT_TOKEN is not set; Telegram bot is disabled");
}

async function shutdown() {
  await bot?.stop();
  server.close(() => process.exit(0));
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
