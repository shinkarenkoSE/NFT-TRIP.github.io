import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Address } from "@ton/core";
import type { TelegramUser } from "./telegram-auth.js";

export interface UserRecord {
  telegramId: number;
  firstName: string;
  lastName?: string;
  username?: string;
  walletAddress?: string;
  walletBoundAt?: string;
  subscriptionVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoreData {
  users: Record<string, UserRecord>;
}

export class WalletAlreadyBoundError extends Error {}

export class UserStore {
  private data: StoreData = { users: {} };
  private writeQueue = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    try {
      this.data = JSON.parse(await readFile(this.filePath, "utf8")) as StoreData;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
      await this.persist();
    }
  }

  getUser(telegramId: number): UserRecord | undefined {
    return this.data.users[String(telegramId)];
  }

  async upsertTelegramUser(user: TelegramUser): Promise<UserRecord> {
    const key = String(user.id);
    const now = new Date().toISOString();
    const existing = this.data.users[key];
    const record: UserRecord = {
      ...existing,
      telegramId: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      username: user.username,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    this.data.users[key] = record;
    await this.persist();
    return record;
  }

  async markSubscriptionVerified(telegramId: number): Promise<void> {
    const record = this.data.users[String(telegramId)];
    if (!record) return;
    record.subscriptionVerifiedAt = new Date().toISOString();
    record.updatedAt = record.subscriptionVerifiedAt;
    await this.persist();
  }

  async bindWallet(telegramId: number, address: string): Promise<UserRecord> {
    const normalizedAddress = Address.parse(address).toRawString();
    const owner = Object.values(this.data.users).find(
      (candidate) =>
        candidate.telegramId !== telegramId &&
        candidate.walletAddress !== undefined &&
        Address.parse(candidate.walletAddress).toRawString() === normalizedAddress
    );
    if (owner) {
      throw new WalletAlreadyBoundError("Wallet is already linked to another Telegram account");
    }

    const record = this.data.users[String(telegramId)];
    if (!record) {
      throw new Error("Telegram user does not exist");
    }
    if (record.walletAddress && Address.parse(record.walletAddress).toRawString() !== normalizedAddress) {
      throw new WalletAlreadyBoundError("Telegram account already has another linked wallet");
    }

    const now = new Date().toISOString();
    record.walletAddress = normalizedAddress;
    record.walletBoundAt = record.walletBoundAt ?? now;
    record.updatedAt = now;
    await this.persist();
    return record;
  }

  private async persist(): Promise<void> {
    const write = this.writeQueue.then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const temporaryPath = `${this.filePath}.tmp`;
      await writeFile(temporaryPath, JSON.stringify(this.data, null, 2), "utf8");
      await rename(temporaryPath, this.filePath);
    });
    this.writeQueue = write.catch(() => undefined);
    await write;
  }
}
