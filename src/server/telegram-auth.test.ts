import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TelegramAuthError, validateTelegramInitData } from "./telegram-auth.js";

const botToken = "123456:test-token-for-nft-trip";

function signedInitData(overrides: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "AAE",
    user: JSON.stringify({ id: 42, first_name: "Ana", username: "ana" }),
    ...overrides
  });
  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  params.set("hash", createHmac("sha256", secretKey).update(dataCheckString).digest("hex"));
  return params.toString();
}

describe("validateTelegramInitData", () => {
  it("accepts data signed with the bot token", () => {
    expect(validateTelegramInitData(signedInitData(), botToken)).toMatchObject({
      id: 42,
      first_name: "Ana"
    });
  });

  it("includes the signature field in the bot-token check", () => {
    const initData = signedInitData({ signature: "ed25519-signature" });
    expect(validateTelegramInitData(initData, botToken)).toMatchObject({ id: 42 });
  });

  it("rejects modified data", () => {
    const tampered = signedInitData().replace("Ana", "Eve");
    expect(() => validateTelegramInitData(tampered, botToken)).toThrow(TelegramAuthError);
  });

  it("rejects expired sessions", () => {
    const old = signedInitData({ auth_date: String(Math.floor(Date.now() / 1000) - 3600) });
    expect(() => validateTelegramInitData(old, botToken)).toThrow("expired");
  });
});
