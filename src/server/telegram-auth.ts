import { createHmac, timingSafeEqual } from "node:crypto";

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export class TelegramAuthError extends Error {}

export function validateTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 300
): TelegramUser {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");

  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) {
    throw new TelegramAuthError("Telegram signature is missing");
  }

  params.delete("hash");
  params.delete("signature");

  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculatedHash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest();
  const receivedHashBuffer = Buffer.from(receivedHash, "hex");

  if (
    receivedHashBuffer.length !== calculatedHash.length ||
    !timingSafeEqual(receivedHashBuffer, calculatedHash)
  ) {
    throw new TelegramAuthError("Telegram signature is invalid");
  }

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate > now + 30 || now - authDate > maxAgeSeconds) {
    throw new TelegramAuthError("Telegram session has expired");
  }

  const rawUser = params.get("user");
  if (!rawUser) {
    throw new TelegramAuthError("Telegram user is missing");
  }

  let user: TelegramUser;
  try {
    user = JSON.parse(rawUser) as TelegramUser;
  } catch {
    throw new TelegramAuthError("Telegram user is invalid");
  }

  if (!Number.isSafeInteger(user.id) || !user.first_name) {
    throw new TelegramAuthError("Telegram user is invalid");
  }

  return user;
}
