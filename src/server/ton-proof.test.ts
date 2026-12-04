import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { beginCell, contractAddress, storeStateInit } from "@ton/core";
import { describe, expect, it } from "vitest";
import { createProofPayload, TonProofError, verifyTonProof } from "./ton-proof.js";

const secret = "test-secret";
const domain = "nft-trip.example";
const now = 1_800_000_000;

function walletProof(telegramId = 42, proofDomain = domain) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const rawPublicKey = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const stateInit = {
    code: beginCell().storeUint(0xc0de, 16).endCell(),
    data: beginCell()
      .storeUint(0, 32)
      .storeUint(698983191, 32)
      .storeBuffer(rawPublicKey)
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
  it("accepts a proof signed by the wallet key", () => {
    const request = walletProof();
    expect(verifyTonProof(request, { secret, telegramId: 42, domain, nowSeconds: now })).toBe(
      request.address
    );
  });

  it("rejects a proof for an address the signer does not control", () => {
    const request = { ...walletProof(), address: walletProof().address };
    expect(() =>
      verifyTonProof(request, { secret, telegramId: 42, domain, nowSeconds: now })
    ).toThrow(TonProofError);
  });

  it("rejects a payload issued to another Telegram account", () => {
    expect(() =>
      verifyTonProof(walletProof(7), { secret, telegramId: 42, domain, nowSeconds: now })
    ).toThrow("another Telegram account");
  });

  it("rejects a proof for another domain", () => {
    expect(() =>
      verifyTonProof(walletProof(42, "evil.example"), {
        secret,
        telegramId: 42,
        domain,
        nowSeconds: now
      })
    ).toThrow("another domain");
  });
});
