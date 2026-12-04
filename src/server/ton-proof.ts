import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify
} from "node:crypto";
import { Address, Cell, contractAddress, loadStateInit } from "@ton/core";

export class TonProofError extends Error {}

export interface TonProofRequest {
  address: string;
  chain?: "-239" | "-3";
  walletStateInit: string;
  proof: {
    timestamp: number;
    domain: { lengthBytes: number; value: string };
    payload: string;
    signature: string;
  };
}

export const PROOF_TTL_SECONDS = 15 * 60;
// Wallet v1/v2, v3/v4, v5 and Telegram Wallet store the public key after these many bits of data.
const PUBLIC_KEY_OFFSETS = [32, 64, 65, 72];
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function sign(secret: string, body: string): Buffer {
  return createHmac("sha256", secret).update(body).digest().subarray(0, 16);
}

export function createProofPayload(
  secret: string,
  telegramId: number,
  nowSeconds = Math.floor(Date.now() / 1000)
): string {
  const body = `${telegramId}.${nowSeconds + PROOF_TTL_SECONDS}.${randomBytes(8).toString("hex")}`;
  return `${body}.${sign(secret, body).toString("hex")}`;
}

function checkPayload(payload: string, secret: string, telegramId: number, nowSeconds: number) {
  const parts = payload.split(".");
  if (parts.length !== 4) throw new TonProofError("Wallet proof payload is invalid");
  const [userId, expires, nonce, mac] = parts;
  const expected = sign(secret, `${userId}.${expires}.${nonce}`);
  const received = Buffer.from(mac, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw new TonProofError("Wallet proof payload is invalid");
  }
  if (Number(userId) !== telegramId) {
    throw new TonProofError("Wallet proof belongs to another Telegram account");
  }
  if (Number(expires) < nowSeconds) {
    throw new TonProofError("Wallet proof has expired");
  }
}

function candidatePublicKeys(stateInit: ReturnType<typeof loadStateInit>): Buffer[] {
  const data = stateInit.data;
  if (!data) return [];
  return PUBLIC_KEY_OFFSETS.filter((offset) => data.bits.length >= offset + 256).map(
    (offset) => {
      const slice = data.beginParse();
      slice.skip(offset);
      return slice.loadBuffer(32);
    }
  );
}

export type PublicKeyFetcher = (
  address: Address,
  chain: TonProofRequest["chain"]
) => Promise<Buffer | undefined>;

export const fetchWalletPublicKey: PublicKeyFetcher = async (address, chain) => {
  const host = chain === "-3" ? "testnet.toncenter.com" : "toncenter.com";
  try {
    const response = await fetch(`https://${host}/api/v2/runGetMethod`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address: address.toRawString(),
        method: "get_public_key",
        stack: []
      }),
      signal: AbortSignal.timeout(5000)
    });
    const body = (await response.json()) as {
      ok?: boolean;
      result?: { exit_code?: number; stack?: [string, string][] };
    };
    const value = body.result?.stack?.[0]?.[1];
    if (!body.ok || body.result?.exit_code !== 0 || !value) return undefined;
    return Buffer.from(BigInt(value).toString(16).padStart(64, "0"), "hex");
  } catch {
    return undefined;
  }
};

function verifySignature(digest: Buffer, signature: Buffer, publicKey: Buffer): boolean {
  return verify(
    null,
    digest,
    createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, publicKey]),
      format: "der",
      type: "spki"
    }),
    signature
  );
}

export async function verifyTonProof(
  request: TonProofRequest,
  options: {
    secret: string;
    telegramId: number;
    domain: string;
    nowSeconds?: number;
    fetchPublicKey?: PublicKeyFetcher;
  }
): Promise<string> {
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const { proof } = request;

  checkPayload(proof.payload, options.secret, options.telegramId, now);

  if (proof.domain.value !== options.domain) {
    throw new TonProofError("Wallet proof was issued for another domain");
  }
  if (Math.abs(now - proof.timestamp) > PROOF_TTL_SECONDS) {
    throw new TonProofError("Wallet proof has expired");
  }

  let address: Address;
  let stateInit: ReturnType<typeof loadStateInit>;
  try {
    address = Address.parse(request.address);
    stateInit = loadStateInit(Cell.fromBase64(request.walletStateInit).beginParse());
  } catch {
    throw new TonProofError("Wallet proof is malformed");
  }
  if (!contractAddress(address.workChain, stateInit).equals(address)) {
    throw new TonProofError("Wallet state does not match the address");
  }

  const workchain = Buffer.alloc(4);
  workchain.writeInt32BE(address.workChain);
  const domainLength = Buffer.alloc(4);
  domainLength.writeUInt32LE(proof.domain.lengthBytes);
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64LE(BigInt(proof.timestamp));

  const message = Buffer.concat([
    Buffer.from("ton-proof-item-v2/"),
    workchain,
    address.hash,
    domainLength,
    Buffer.from(proof.domain.value),
    timestamp,
    Buffer.from(proof.payload)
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
  const signature = Buffer.from(proof.signature, "base64");

  let verified = candidatePublicKeys(stateInit).some((publicKey) =>
    verifySignature(digest, signature, publicKey)
  );
  if (!verified && options.fetchPublicKey) {
    // Wallets that rotate keys keep the current one only in on-chain state.
    const liveKey = await options.fetchPublicKey(address, request.chain);
    verified = liveKey?.length === 32 && verifySignature(digest, signature, liveKey);
  }
  if (!verified) {
    throw new TonProofError("Wallet signature is invalid");
  }

  return address.toRawString();
}
