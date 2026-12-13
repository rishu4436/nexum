import {expect,it} from "vitest";
import {DAY_MS,type SwapFill} from "./alpha";
import {entitlement,phaseError,phaseTerms,proofs,schedule,totals} from "./booster";
import {advance,demoView,sample} from "./booster-demo";

const start=Date.UTC(2026,5,1,12);
const {rules}=sample(start,{start,days:2,buys:2,dollars:1,separateDays:true,days2:3,buys2:3,dollars2:8,separateDays2:true});
const {split,end,unlock,expiry}=schedule(rules);
const fill=(order:string,time:number,ada=8):SwapFill=>({
  order,time,batch:"batch-"+order,from:"tADA",asset:rules.asset,ada:String(ada*1e6),usdMicrosPerAda:"1000000"
});

it("uses the original fields for both phases of existing campaigns",()=>{
  const {rules:r}=sample(start,{start,days:4,buys:3,dollars:10});
  expect(phaseTerms(r,1)).toEqual({days:4,buys:3,dollars:10,separateDays:false});
  expect(schedule(r).expiry).toBe(start+39*DAY_MS);
  expect(phaseError(r)).toBeUndefined();
  expect(phaseError({...r,days2:2,separateDays2:true})).toMatch(/Phase 2/);
});

it("enforces separate UTC dates, phase-specific minimums and half-open windows",()=>{
  expect([split,end,unlock,expiry]).toEqual([2,5,6,36].map(days=>start+days*DAY_MS));
  const midnight=start+DAY_MS/2;
  const fills=[
    fill("first",midnight-2000,1),fill("same day",midnight-1000),fill("second",midnight,1),
    fill("small",split,7),fill("third",split+1),fill("fourth",split+DAY_MS),
    fill("fourth",split+2*DAY_MS),fill("late",end)
  ];
  const partial=proofs(rules,start,unlock,fills);
  expect(partial.map(group=>group.map(row=>row.order))).toEqual([["first","second"],["third","fourth"]]);
  const full=proofs(rules,start,unlock,[...fills,fill("fifth",end-1)].reverse());
  expect(full[1]).toHaveLength(3);
  const p={address:"a",joined:start,alpha:0,proofs:partial},q={...p,proofs:full};
  const counts=totals(rules,{p,q});
  expect(counts).toEqual([2,1]);
  expect(entitlement(rules,counts,p)).toBe(2000n);
  expect(entitlement(rules,counts,q)).toBe(8000n);
  expect(proofs(rules,start,unlock,fills.filter(f=>f.order!=="second"))[1]).toEqual([]);
});

it("advances only at UTC midnight and claims the two practice budgets once",()=>{
  let s=advance(sample(start,{start,days:1,days2:2,buys2:2,dollars2:9,separateDays2:true}),"join");
  for(const action of ["buy","advance","buy","buy"] as const)s=advance(s,action);
  expect(demoView(s).mine?.proofs[1]).toHaveLength(1);
  expect(s.fills.at(-1)?.ada).toBe("9000000");
  s=advance(s,"nextDay");
  expect(s.now%DAY_MS).toBe(0);
  for(const action of ["buy","advance","claim","claim"] as const)s=advance(s,action);
  expect(s.credited).toBe("10000");
  expect(s.remaining).toBe("0");
});
