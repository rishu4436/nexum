import { describe, expect, it } from "vitest";

import { demoContribute, demoResolve, newDemo, readDemoLaunches, saveDemoProject } from "./demo";
import { formatAda, parseAda, parseLaunchId, positive, quoteLaunch, statusAt } from "./domain";

const now = Date.UTC(2026, 11, 11);

describe("protection and amount boundaries", () => {
  it("round-trips ADA without floating point and preserves a single lovelace", () => {
    expect(parseAda("10000000001.000001")).toBe(10000000001000001n);
    expect(formatAda(10000000001000001n)).toBe("10,000,000,001.000001 ADA");
    expect(() => parseAda("1.0000001")).toThrow();
    expect(positive.safeParse("01").success).toBe(false);
  });

  it("keeps a sale network in its canonical identity", () => {
    const id = `preprod-${"a".repeat(64)}-1`;
    expect(parseLaunchId(id)).toEqual({ network: "preprod", version: 1, anchor: { txHash: "a".repeat(64), outputIndex: 1 } });
    expect(parseLaunchId(id.replace("preprod-", "preprod-v2-"))).toEqual({ network: "preprod", version: 2, anchor: { txHash: "a".repeat(64), outputIndex: 1 } });
    expect(() => parseLaunchId(id.replace("preprod", "mainnet"))).toThrow();
  });

  it("closes the contribution interval exactly at the deadline or cap", () => {
    expect(statusAt("open", now - 1, now, now)).toBe("awaiting-close");
    expect(statusAt("open", now - 1, now + 1, now, true)).toBe("awaiting-close");
    expect(statusAt("failed", now - 1, now, now + 1)).toBe("failed");
  });

  it("quotes exact allocation and rejects excess capacity and failed sales", () => {
    const [launch, , failed] = readDemoLaunches(newDemo(now));
    expect(quoteLaunch(launch, "2", now)).toMatchObject({ principal: "20000000", allocation: "100", deposit: "3000000" });
    expect(() => quoteLaunch(launch, "1351", now)).toThrow("capacity");
    expect(() => quoteLaunch(failed, "1", now)).toThrow("window");
  });
});

describe("isolated demo accounting", () => {
  it("saves a local project, restores its exact sale terms and rejects stale or duplicate contributions", () => {
    const draft = {
      metadata: {name:"Garden",symbol:"GRDN",description:"A virtual project"},
      terms: {name:"Garden",supply:"200",lotTokens:"5",lotLovelace:"2000000",minLots:"1",capLots:"2",
        opensAt:now,closesAt:now+60_000,treasury:"Demo treasury"},
    };
    const state = saveDemoProject(newDemo(now), draft, now);
    const id = state.projects[0].id;
    expect(id).toMatch(/^demo-project-[0-9a-f]{32}$/);
    const launch = readDemoLaunches(JSON.parse(JSON.stringify(state)), now).find(item => item.id === id)!;
    expect(launch).toMatchObject({network:"demo",status:"open",symbol:"GRDN",lotTokens:"5",policyId:"",stateTx:null});
    expect(quoteLaunch(launch,"2",now)).toMatchObject({allocation:"10",principal:"4000000",expiresAt:now+60_000});
    const funded = demoContribute(state,launch,"2",now,"demo-receipt");
    expect(() => demoContribute(funded,launch,"1",now,"second")).toThrow();
    expect(() => demoContribute(funded,launch,"1",now,"demo-receipt")).toThrow();
    expect(demoResolve(funded,"demo-receipt","claimed").tokens.GRDN).toBe("10");
    expect(() => saveDemoProject(state,draft,now)).toThrow("unique ticker");
    expect(() => saveDemoProject(state,{...draft,terms:{...draft.terms,supply:"1"}},now)).toThrow();
    expect(() => saveDemoProject(state,draft,now+60_000)).toThrow("future");
  });
  it("returns exactly the virtual principal and deposit on failure once", () => {
    const initial = newDemo(now);
    const funded = demoContribute(initial, readDemoLaunches(initial)[0], "2", now, "a", "newsletter", 7);
    expect(funded.balance).toBe("2477000000");
    expect(funded.positions[0].points).toBe(7);
    const refunded = demoResolve(funded, "a", "refunded");
    expect(refunded.balance).toBe(initial.balance);
    expect(refunded.positions[0].status).toBe("refunded");
    expect(refunded.positions[0].points).toBe(0);
    expect(() => demoResolve(refunded, "a", "refunded")).toThrow();
    expect(initial.positions).toHaveLength(0);
  });

  it("returns only the deposit on success and delivers the virtual tokens", () => {
    const initial = newDemo(now);
    const funded = demoContribute(initial, readDemoLaunches(initial)[0], "1", now, "b");
    const settled = demoResolve(funded, "b", "claimed");
    expect(settled.balance).toBe("2490000000");
    expect(settled.tokens.ARC).toBe("50");
  });

  it("removes all project points after a failed simulation and preserves separate refund rights", () => {
    const initial = newDemo(now);
    const sale = readDemoLaunches(initial)[0];
    const first = demoContribute(initial, sale, "1", now, "one", "blog", 12);
    const both = demoContribute(first, sale, "2", now, "two", "blog", 12);
    const failed = demoResolve(both, "one", "refunded");
    expect(failed.positions.map(item => [item.status,item.points])).toEqual([["refunded",0],["refundable",0]]);
    expect(readDemoLaunches(failed)[0].status).toBe("failed");
    expect(() => demoResolve(failed, "two", "claimed")).toThrow("outcome");
    expect(() => demoContribute(failed, sale, "1", now, "three")).toThrow();
    expect(demoResolve(failed, "two", "refunded").balance).toBe(initial.balance);
  });
});
