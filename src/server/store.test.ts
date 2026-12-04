import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UserStore, WalletAlreadyBoundError } from "./store.js";

const directories: string[] = [];

async function createStore() {
  const directory = await mkdtemp(join(tmpdir(), "nft-trip-"));
  directories.push(directory);
  const store = new UserStore(join(directory, "users.json"));
  await store.load();
  return { store, file: join(directory, "users.json") };
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("UserStore", () => {
  it("persists a wallet binding", async () => {
    const { store, file } = await createStore();
    await store.upsertTelegramUser({ id: 1, first_name: "Ana" });
    await store.bindWallet(1, "UQ_wallet");

    const reloaded = new UserStore(file);
    await reloaded.load();
    expect(reloaded.getUser(1)?.walletAddress).toBe("UQ_wallet");
  });

  it("prevents one wallet from being linked to two Telegram accounts", async () => {
    const { store } = await createStore();
    await store.upsertTelegramUser({ id: 1, first_name: "Ana" });
    await store.upsertTelegramUser({ id: 2, first_name: "Bob" });
    await store.bindWallet(1, "UQ_wallet");

    await expect(store.bindWallet(2, "uq_WALLET")).rejects.toThrow(WalletAlreadyBoundError);
  });
});
