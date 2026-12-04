import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { beginCell, contractAddress, storeStateInit } from "@ton/core";
import { describe, expect, it } from "vitest";
import { createProofPayload, TonProofError, verifyTonProof } from "./ton-proof.js";

const secret = "test-secret";
const domain = "nft-trip.example";
const now = 1_800_000_000;

function rawKey(publicKey: KeyObject): Buffer {
  return publicKey.export({ format: "der", type: "spki" }).subarray(-32);
}

function walletProof(
  telegramId = 42,
  proofDomain = domain,
  keys = generateKeyPairSync("ed25519"),
  storedKey = rawKey(keys.publicKey),
  keyOffset = 64
) {
  const { privateKey } = keys;
  const stateInit = {
    code: beginCell().storeUint(0xc0de, 16).endCell(),
    data: beginCell()
      .storeUint(0, keyOffset)
      .storeBuffer(storedKey)
      .storeBit(0)
      .endCell()
  };
  const address = contractAddress(0, stateInit);
  const payload = createProofPayload(secret, telegramId, now);

  const workchain = Buffer.alloc(4);
  workchain.writeInt32BE(0);
  const domainLength = Buffer.alloc(4);
  domainLength.writeUInt32LE(Buffer.byteLength(proofDomain));
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64LE(BigInt(now));
  const message = Buffer.concat([
    Buffer.from("ton-proof-item-v2/"),
    workchain,
    address.hash,
    domainLength,
    Buffer.from(proofDomain),
    timestamp,
    Buffer.from(payload)
  ]);
  const digest = createHash("sha256")
    .update(
      Buffer.concat([
        Buffer.from([0xff, 0xff]),
        Buffer.from("ton-connect"),
        createHash("sha256").update(message).digest()
      ])
    )
    .digest();

  return {
    address: address.toRawString(),
    walletStateInit: beginCell().store(storeStateInit(stateInit)).endCell().toBoc().toString("base64"),
    proof: {
      timestamp: now,
      domain: { lengthBytes: Buffer.byteLength(proofDomain), value: proofDomain },
      payload,
      signature: sign(null, digest, privateKey).toString("base64")
    }
  };
}

describe("verifyTonProof", () => {
  const options = { secret, telegramId: 42, domain, nowSeconds: now };

  it("accepts a proof signed by the wallet key", async () => {
    const request = walletProof();
    await expect(verifyTonProof(request, options)).resolves.toBe(request.address);
  });

  it("accepts a Telegram Wallet key stored at bit 72", async () => {
    const keys = generateKeyPairSync("ed25519");
    const request = walletProof(42, domain, keys, rawKey(keys.publicKey), 72);
    await expect(verifyTonProof(request, options)).resolves.toBe(request.address);
  });

  it("uses the on-chain key for rotated wallets", async () => {
    const keys = generateKeyPairSync("ed25519");
    const request = walletProof(42, domain, keys, randomBytes(32));
    await expect(verifyTonProof(request, options)).rejects.toThrow("signature is invalid");
    await expect(
      verifyTonProof(request, {
        ...options,
        fetchWalletKey: async () => ({ deployed: true, publicKey: rawKey(keys.publicKey) })
      })
    ).resolves.toBe(request.address);
  });

  it("rejects the original key after the wallet rotated it", async () => {
    const request = walletProof();
    await expect(
      verifyTonProof(request, {
        ...options,
        fetchWalletKey: async () => ({ deployed: true, publicKey: randomBytes(32) })
      })
    ).rejects.toThrow("signature is invalid");
  });

  it("uses the stateInit key for undeployed wallets", async () => {
    const request = walletProof();
    await expect(
      verifyTonProof(request, { ...options, fetchWalletKey: async () => ({ deployed: false }) })
    ).resolves.toBe(request.address);
  });

  it("rejects a proof for an address the signer does not control", async () => {
    const request = { ...walletProof(), address: walletProof().address };
    await expect(verifyTonProof(request, options)).rejects.toThrow(TonProofError);
  });

  it("rejects a payload issued to another Telegram account", async () => {
    await expect(verifyTonProof(walletProof(7), options)).rejects.toThrow(
      "another Telegram account"
    );
  });

  it("rejects a proof for another domain", async () => {
    await expect(verifyTonProof(walletProof(42, "evil.example"), options)).rejects.toThrow(
      "another domain"
    );
  });
});
