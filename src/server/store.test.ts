import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Address } from "@ton/core";
import { UserStore, WalletAlreadyBoundError } from "./store.js";

const directories: string[] = [];
const walletRaw = "0:" + "ab".repeat(32);
const otherWalletRaw = "0:" + "cd".repeat(32);
const walletFriendly = Address.parse(walletRaw).toString({ bounceable: false });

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
    await store.bindWallet(1, walletFriendly);

    const reloaded = new UserStore(file);
    await reloaded.load();
    expect(reloaded.getUser(1)?.walletAddress).toBe(walletRaw);
  });

  it("prevents one wallet from being linked to two Telegram accounts", async () => {
    const { store } = await createStore();
    await store.upsertTelegramUser({ id: 1, first_name: "Ana" });
    await store.upsertTelegramUser({ id: 2, first_name: "Bob" });
    await store.bindWallet(1, walletRaw);

    await expect(store.bindWallet(2, walletFriendly)).rejects.toThrow(WalletAlreadyBoundError);
  });

  it("keeps the first wallet linked to a Telegram account", async () => {
    const { store } = await createStore();
    await store.upsertTelegramUser({ id: 1, first_name: "Ana" });
    await store.bindWallet(1, walletRaw);

    await expect(store.bindWallet(1, otherWalletRaw)).rejects.toThrow(WalletAlreadyBoundError);
    await expect(store.bindWallet(1, walletFriendly)).resolves.toMatchObject({
      walletAddress: walletRaw
    });
  });

  it("recovers after a failed write", async () => {
    const directory = await mkdtemp(join(tmpdir(), "nft-trip-"));
    directories.push(directory);
    const file = join(directory, "nested", "users.json");
    const store = new UserStore(file);
    await store.load();

    await rm(join(directory, "nested"), { recursive: true });
    await writeFile(join(directory, "nested"), "");
    await expect(store.upsertTelegramUser({ id: 1, first_name: "Ana" })).rejects.toThrow();

    await rm(join(directory, "nested"));
    await mkdir(join(directory, "nested"));
    await store.upsertTelegramUser({ id: 1, first_name: "Ana" });
    const reloaded = new UserStore(file);
    await reloaded.load();
    expect(reloaded.getUser(1)?.firstName).toBe("Ana");
  });
});
