import { expect, it } from "vitest";
import { newDemo } from "./demo";
import { simulateOrder } from "./demo-exchange";
import { calculate } from "./swap";
import { candles, linksFor, publicMetadata, simulatedMarkets } from "./markets";

it("preserves founder links through original metadata, rejecting unsafe targets",()=>{
  const m={name:"Arcline",description:"A public description",symbol:"ARC",website:"https://example.org",x:"arc_dev"};
  const legacy={...m,website:undefined,x:undefined,description:publicMetadata(m).description};
  expect(linksFor(legacy)).toEqual({website:m.website,x:m.x});
  expect(linksFor({...m,website:"javascript:alert(1)",x:"bad/link"})).toEqual({website:undefined,x:undefined});
});
it("groups real observations without manufacturing missing candles",()=>{
  expect(candles([{time:1,price:2},{time:2,price:7},{time:3,price:1},{time:999999,price:3}],5))
    .toEqual([{time:0,open:2,high:7,low:1,close:1},{time:900000,open:3,high:3,low:3,close:3}]);
});
it("simulates both directions, deducts fees and rejects an old quote",()=>{
  const initial=newDemo(1);
  const {pool,asset}=simulatedMarkets(initial)[0];
  const quote=calculate(pool!,"tADA",5000000n,50)!;
  const spec={asset,pool:pool!.ref,amount:"5000000",minimum:quote.minimum,from:"tADA" as const,slippage:50};
  const next=simulateOrder(initial,spec,3);
  expect(next.tokens.ARC).toBe(quote.expected);
  expect(next.balance).toBe("2492795000");
  expect(()=>simulateOrder(next,spec,4)).toThrow(/pool changed/);
  const after=simulatedMarkets(next)[0].pool!;
  const reverse=calculate(after,"token",BigInt(quote.expected),50)!;
  const sold=simulateOrder(next,{...spec,pool:after.ref,from:"token",amount:quote.expected,minimum:reverse.minimum},5);
  expect(sold.tokens.ARC).toBe("0");
  expect(sold.balance).toBe(String(BigInt(next.balance)+BigInt(reverse.expected)-2200000n-BigInt(reverse.expected)/1000n));
  expect(newDemo(6).tokens).toEqual({});
});

it("adds executed ADA volume per interval and retains an isolated first trade",()=>{
  expect(candles([{time:1,price:2,volume:4},{time:2,price:3,volume:7},{time:900000,price:1,volume:1}],5))
    .toEqual([{time:0,open:2,high:3,low:2,close:3,volume:11},{time:900000,open:1,high:1,low:1,close:1,volume:1}]);
});
