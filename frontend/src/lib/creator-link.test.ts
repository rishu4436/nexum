import { expect, it } from "vitest";
import { creatorPath, linkedCreator } from "./creator-link";
import { normalizePaymentAddress } from "./wallet";

const asset="ab".repeat(28)+"01";
const creator=normalizePaymentAddress("61"+"12".repeat(28),"mainnet").address;
const query=new URLSearchParams({asset,creator});

it("keeps a creator link scoped to one exact unit and a canonical payment address on the current network",()=>{
  expect(creatorPath(asset,creator,"mainnet")).toBe("/trade?asset="+asset+"&creator="+creator);
  expect(linkedCreator(query,asset,"mainnet")).toBe(creator);
  expect(linkedCreator(query,asset+"00","mainnet")).toBeUndefined();
  expect(linkedCreator(query,asset,"preprod")).toBeUndefined();
  for(const value of ["61"+"12".repeat(28),creator+"x","",creator.toUpperCase()])
    expect(creatorPath(asset,value,"mainnet")).toBeUndefined();
  for(const more of ["&order=x","&asset="+asset,"&creator="+creator])
    expect(linkedCreator(new URLSearchParams(query+more),asset,"mainnet")).toBeUndefined();
});

it("excludes self-links even when the same payment key has another stake address",()=>{
  const preprod=normalizePaymentAddress("60"+"12".repeat(28)).address;
  const test=new URLSearchParams({asset,creator:preprod});
  expect(linkedCreator(test,asset,"preprod")).toBe(preprod);
  expect(linkedCreator(test,asset,"yaci")).toBeUndefined();
  expect(linkedCreator(test,asset,"preprod",preprod)).toBeUndefined();
  expect(linkedCreator(test,asset,"preprod",normalizePaymentAddress("00"+"12".repeat(56)).address)).toBeUndefined();
  expect(linkedCreator(test,asset,"preprod",normalizePaymentAddress("60"+"34".repeat(28)).address)).toBe(preprod);
  const treasury=normalizePaymentAddress("60"+"34".repeat(28)).address;
  expect(creatorPath(asset,treasury,"preprod",treasury)).toBeUndefined();
  expect(linkedCreator(test,asset,"preprod",treasury,treasury)).toBeUndefined();
  expect(linkedCreator(test,asset,"preprod",undefined,preprod)).toBeUndefined();
});
