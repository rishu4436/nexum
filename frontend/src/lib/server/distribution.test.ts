import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { defaults, designSchema, shareParams, widgetSnippet } from "../distribution";
import { acquireSubmission, campaignStats, commitConfirmation, createCampaign, createProject, creditsForProject, designFor, finishSubmission, intentById, linkMint, noteVisit, publishProject, qualifyCampaign, saveDesign, saveIntent } from "./db";

vi.mock("server-only",()=>({}));
vi.stubEnv("NEXUM_DATA_DIR",mkdtempSync(join(tmpdir(),"nexum-distribution-")));

it("keeps branding and attribution scoped to one founder project and confirmed ledger records",()=>{
  function project(){
    return createProject({address:"founder",network:"preprod"},{
      metadata:{name:"Launch",symbol:"ARC",description:"Sample launch"},
      terms:{name:"ARC",supply:"100",capLots:"100",minLots:"10",lotTokens:"1",lotLovelace:"2000000",opensAt:1,closesAt:1000,treasury:"founder"}
    }).id;
  }
  const id=project(),other=project(),saleId="preprod-v2-"+"a".repeat(64)+"-0";
  linkMint(id,saleId,"a".repeat(64));
  publishProject(id);
  const {id:campaign}=createCampaign(id,{name:"Arc",channel:"Blog",points:5,starts:1,ends:1000});
  saveDesign(id,"",defaults);
  expect(designFor(id,campaign)).toEqual(defaults);
  saveDesign(id,campaign,{...defaults,accent:"#ffaaaa"});
  expect(designFor(id,campaign)?.accent).toBe("#ffaaaa");
  expect(()=>saveDesign(other,campaign,defaults)).toThrow();
  noteVisit(other,campaign,"visitor",true);
  expect(campaignStats(other,"other")).toHaveLength(1);
  for(const quoted of [false,true,true,false]) noteVisit(id,campaign,"visitor",quoted);
  noteVisit(id,campaign,"second",false);
  for(const prefix of ["b","c","d"]){
    const hash=prefix.repeat(64);
    const tx=saveIntent({network:"preprod",owner:"buyer",action:"contribute",cbor:"a0",ledgerStart:1,ledgerEnd:20,expires:Date.now()+20000,
      hash,evidence:{saleId,campaign,campaignPoints:5,principal:"9007199254740993",receipt:hash}})!;
    const lease=acquireSubmission(tx,"84cafe")!;
    finishSubmission(tx,lease.lease,"uncertain");
    if(prefix!=="d")commitConfirmation(intentById(tx)!,4,5,0);
  }
  expect(campaignStats(id,saleId).find(r=>r.campaign===campaign)).toEqual({
    campaign,visits:2,quotes:1,receipts:2,wallets:1,points:10,principal:"18014398509481986"
  });
  const credits=creditsForProject(id), stats=campaignStats(id,saleId);
  expect(credits).toHaveLength(2);
  for (const outcome of ["failed","unknown","successful","open"] as const) {
    const display=qualifyCampaign(outcome,credits,stats);
    const points=outcome==="failed"||outcome==="unknown"?0:5;
    expect(display.credits.map(row=>row.points)).toEqual([points,points]);
    expect(display.stats.find(row=>row.campaign===campaign)).toMatchObject({receipts:2,points:points*2,principal:"18014398509481986"});
  }
  expect(creditsForProject(id)).toEqual(credits);
});
it("limits branding to exact origins, validated artwork, and mode-specific links",()=>{
  for(const site of ["https://user@bad.example","https://example.org/a","http://example.org","https://evil.example;"]){
    expect(designSchema.safeParse({...defaults,site}).success).toBe(false);
  }
  expect(designSchema.safeParse({...defaults,site:"https://launch.example"}).success).toBe(true);
  expect(designSchema.safeParse({...defaults,wallpaper:"https://example.org/banner.png"}).success).toBe(false);
  expect(shareParams("preprod","spring",defaults).has("demo")).toBe(false);
  expect(shareParams("demo","spring",defaults).get("demo")).toBe("1");
  expect(widgetSnippet("https://example.org","demo-arc","demo",'bad" id="x',defaults)).not.toContain('id="x"');
});
