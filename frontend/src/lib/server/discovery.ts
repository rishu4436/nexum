import "server-only";
import { z } from "zod";
import { description, hash, launchId, paymentAddress, vestingTerms } from "../domain";
import { HttpError } from "./request-body";

const entry=z.object({
  launchId:launchId.refine(id=>id.startsWith("preprod-")), owner:paymentAddress, metadata:description,
  mintTx:hash.nullable(), vesting:vestingTerms.nullable(), vestingTx:hash.nullable(),
  vestingIndex:z.number().int().nonnegative().nullable()
});

export function publishedCatalog() {
  try { return z.array(entry).max(30).parse(JSON.parse(process.env.NEXUM_DISCOVERY_CATALOG ?? "")); }
  catch { throw new HttpError(503,"The published launch directory is temporarily unavailable."); }
}

export function creatorUnavailable() {
  return new HttpError(503,"The launch service is offline. Studio, protected-sale transactions and account history will resume when it reconnects.");
}

export function publicRead(route:string) {
  return ["launches","health","ready","market","assets","swaps","quotes"].includes(route);
}
