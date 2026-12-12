import { describe, it,expect,vi,afterEach } from "vitest";
import { deserializeAddress,pubKeyAddress,serializeAddressObj } from "@meshsdk/core";
import { normalizePaymentAddress,holdBrowserNetwork,type BrowserWallet } from "../wallet";
import { dexFor,orderParts,lpUnit } from "./minswap";
import { feeTreasury } from "./fee-payment";
import { getChain } from "./chain";
import { NextRequest } from "next/server";
import { GET,POST } from "@/app/exchange/[action]/route";
import { MIN } from "../swap";
vi.mock("server-only",()=>({}));
afterEach(()=>vi.unstubAllEnvs());
describe("Mainnet exchange boundary",()=>{
  const owner=serializeAddressObj(pubKeyAddress("ab".repeat(28)),1);
  const testnet=serializeAddressObj(pubKeyAddress("ab".repeat(28)),0);
  const asset="8ebb4f0eb39543cdab83eb35f5f194798817eaaa3061872b4101efdb0014df104d4554455241";
  const dex=dexFor("mainnet");
  it("uses the Mainnet LP identity and sends orders only to the V2 Mainnet script",()=>{
    expect(lpUnit(asset,dex.policy)).toBe("f5808c2c990d86da54bfc97d89cee6efa20cd8461616359478d96b4c80c07ca98962c5083f0047d804b2a9693a2fa867eb0ade88ec1f2d8778a6d42b");
    const swap={asset,from:"tADA" as const,amount:"5432100",minimum:"2",expected:"3",slippage:50,pool:"x",expiry:1800000000000};
    const {selection}=orderParts(owner,swap,dex);
    expect(selection.address.startsWith("addr1")).toBe(true);
    expect(deserializeAddress(selection.address).scriptHash).toBe(dex.order);
    expect(selection.lovelace).toBe("9432100");
    expect(()=>orderParts(testnet,swap,dex)).toThrow();
    expect(()=>orderParts(owner,{...swap,asset:MIN},dexFor("preprod"))).toThrow();
  });
  it("checks both network ID and account address before a signature",async()=>{
    expect(normalizePaymentAddress(owner,"mainnet").address).toBe(owner);
    expect(()=>normalizePaymentAddress(testnet,"mainnet")).toThrow();
    await expect(holdBrowserNetwork({getNetworkId:async()=>0} as BrowserWallet,"mainnet")).rejects.toThrow(/Mainnet/);
  });
  it("rejects testnet treasuries and never falls back to the Preprod provider key",async()=>{
    vi.stubEnv("NEXUM_HOST_MODE","live");vi.stubEnv("NEXUM_PUBLIC_NETWORK","mainnet");vi.stubEnv("CARDANO_NETWORK","mainnet");
    vi.stubEnv("NEXUM_READ_ONLY","false");vi.stubEnv("DEMETER_MAINNET_API_KEY",undefined);vi.stubEnv("DEMETER_API_KEY","preprod-key");
    vi.stubEnv("NEXUM_MAINNET_FEE_ADDRESS",testnet);
    expect(()=>feeTreasury("mainnet")).toThrow();
    const health=await GET(new NextRequest("https://test.net/exchange/health"),{params:Promise.resolve({action:"health"})});
    expect(await health.json()).toMatchObject({network:"mainnet",providerConfigured:false,readOnly:true});
    vi.stubEnv("NEXUM_MAINNET_FEE_ADDRESS",owner);
    expect(feeTreasury("mainnet")).toBe(owner);
    await expect(getChain(true)).rejects.toThrow(/provider/);
    await expect(getChain()).rejects.toThrow(/offline/);
    vi.stubEnv("NEXUM_APP_ORIGIN","https://test.net");
    const response=await POST(new NextRequest("https://test.net/exchange/balance",{method:"POST",headers:{origin:"https://test.net","content-type":"application/json"},body:JSON.stringify({network:"preprod",address:testnet,utxos:["00"]})}),{params:Promise.resolve({action:"balance"})});
    expect(response.status).toBe(400);
  });
});
