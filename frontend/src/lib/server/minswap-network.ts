import "server-only";
import { createHash } from "node:crypto";
import type { ChainName } from "../domain";

// Minswap SDK DexV2Constant.CONFIG. LP units combine the network policy and the pair hash.
export const POOL = "addr_test1zrtt4xm4p84vse3g3l6swtf2rqs943t0w39ustwdszxt3l5rajt8r8wqtygrfduwgukk73m5gcnplmztc5tl5ngy0upqhns793";
export const POLICY = "d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b";
export const AUTH = POLICY + "4d5350";
const sha3 = (hex: string) => createHash("sha3-256").update(hex, "hex").digest("hex");
export const lpUnit = (asset: string,policy=POLICY) => policy + sha3(sha3("") + sha3(asset));
export const ORDER = "da9525463841173ad1230b1d5a1b5d0a3116bbdeb4412327148a1b7a";
export const PREPROD={pool:POOL,order:ORDER,policy:POLICY,id:0 as const};
const MAINNET={
  pool:"addr1z84q0denmyep98ph3tmzwsmw0j7zau9ljmsqx6a4rvaau66j2c79gy9l76sdg0xwhd7r0c0kna0tycz4y5s6mlenh8pq777e2a",
  order:"c3e28c36c3447315ba5a56f33da6a6ddc1770a876a8d9f0cb3a97c4c",
  policy:"f5808c2c990d86da54bfc97d89cee6efa20cd8461616359478d96b4c",id:1 as const
};
export const dexFor=(name:ChainName)=>name==="mainnet"?MAINNET:PREPROD;
