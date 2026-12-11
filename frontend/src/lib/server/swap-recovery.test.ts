import { expect,it,vi } from "vitest";
import type { Chain } from "./chain";
import { observeOrder, seal, unseal } from "./swap-recovery";
import { MIN } from "../swap";
vi.mock("server-only",()=>({}));
const record={hash:"ab".repeat(32),network:"preprod" as const,owner:"addr_test",action:"swap",cbor:"abcd",expires:111,ledgerEnd:50,ledgerStart:null,signed:"sealed bytes",
  evidence:{swap:{asset:MIN,from:"tADA" as const,amount:"5000000",minimum:"1",slippage:50,pool:"test",expected:"2",expiry:120},
    output:{index:0,address:"pool",datum:"aabb",lovelace:"9000000"}}};
it("authenticates the encrypted receipt and rejects altered or wrong-network data",()=>{
  const sealed=seal(record);
  expect(sealed).not.toContain(record.signed);
  expect(unseal(sealed)).toEqual(record);
  expect(()=>unseal(sealed.slice(0,50)+(sealed[50]==="a"?"b":"a")+sealed.slice(51))).toThrow(/Invalid/);
  expect(()=>unseal(seal({...record,network:"yaci"}))).toThrow(/Invalid/);
});
it("retains uncertain orders after TTL and checks original placement before a payout",async()=>{
  const get=vi.fn().mockRejectedValueOnce({status:404}).mockRejectedValueOnce({status:404}).mockResolvedValue({hash:record.hash,valid_contract:true});
  const chain={name:"preprod",slot:30,provider:{get,fetchUTxOs:vi.fn().mockResolvedValue([])}} as unknown as Chain;
  expect(await observeOrder(chain,record)).toMatchObject({status:"uncertain",canRetry:true});
  chain.slot=51;
  expect(await observeOrder(chain,record)).toMatchObject({status:"uncertain",canRetry:false});
  expect(await observeOrder(chain,record)).toMatchObject({status:"uncertain",observation:"mismatch"});
});
