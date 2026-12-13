import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Chain } from "./chain";
import { HttpError } from "./http";
import { execution } from "./minswap";
import type { SwapIntent } from "./transactions";
import type { TransactionObservation } from "../domain";

type Record = SwapIntent & { creator?:string; inviter?:string; signed?: string; signedAt?: number };
const local = globalThis as typeof globalThis & { nexumSwapKey?: Buffer };
function key() {
  const secret = process.env.NEXUM_SWAP_SEAL?.trim();
  if (secret && /^[a-f0-9]{64}$/.test(secret)) return Buffer.from(secret,"hex");
  if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) return local.nexumSwapKey ??= randomBytes(32);
  throw new HttpError(503,"Exchange recovery storage is unavailable.");
}
export function encryptReview(order:unknown) {
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",key(),iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(order),"utf8"),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString("base64url");
}
export function seal(order:Record) { return encryptReview(order); }
export function decryptReview(value:string):unknown {
  const secret = key();
  try {
    const data=Buffer.from(value,"base64url");
    const cipher=createDecipheriv("aes-256-gcm",secret,data.subarray(0,12));
    cipher.setAuthTag(data.subarray(12,28));
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString("utf8"));
  } catch { throw new HttpError(400,"Invalid exchange receipt."); }
}
export function unseal(value:string):Record {
  try {
    const order=decryptReview(value) as Record;
    if (order.action!=="swap" || !["preprod","mainnet"].includes(order.network) || !order.evidence.swap || !order.evidence.output || !order.ledgerEnd) throw new Error();
    return order;
  } catch { throw new HttpError(400,"Invalid exchange receipt. Check the order hash in the explorer."); }
}
export async function observeOrder(chain:Chain, order:Record):Promise<TransactionObservation> {
  if (!order.signed) return {hash:order.hash,status:"uncertain",observation:"unavailable"};
  return observePlacement(chain,order);
}

export async function observePlacement(chain:Chain, order:Pick<SwapIntent,"hash"|"owner"|"evidence"|"ledgerEnd">):Promise<TransactionObservation> {
  const {hash,owner,evidence:{swap,output}} = order;
  const pending = {hash,swap,status:"uncertain",observation:"unavailable"};
  if (!swap || !output || chain.name === "yaci" || owner.startsWith("addr1")!==(chain.name==="mainnet")) return pending;
  try {
    const detail = await chain.provider.get("txs/"+hash);
    if (detail.hash!==hash) return pending;
    if (detail.valid_contract===false) return {...pending,status:"rejected",observation:"mismatch"};
    if (detail.valid_contract!==true) return pending;
    const outputs = await chain.provider.fetchUTxOs(hash);
    const placed = outputs.find(o=>o.input.outputIndex===output.index && o.output.address===output.address);
    const amount = (unit:string) => placed?.output.amount.find(a=>a.unit===unit)?.quantity;
    if (!placed || placed.output.plutusData!==output.datum || amount("lovelace")!==output.lovelace ||
        (output.unit && amount(output.unit)!==output.quantity)) return {...pending,observation:"mismatch"};
    return {hash,swap,status:"confirmed",observation:"indexed",execution:await execution(chain,hash,output.index,owner,swap)};
  } catch(error) {
    if ((error as {status?:number})?.status === 404) return {...pending,observation:"missing",canRetry:chain.slot < (order.ledgerEnd ?? 0)};
    return pending;
  }
}
