import { describe, expect, it } from "vitest";

import { demoContribute, demoResolve, newDemo, readDemoLaunches } from "./demo";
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
  it("returns exactly the virtual principal and deposit on failure once", () => {
    const initial = newDemo(now);
    const funded = demoContribute(initial, readDemoLaunches(initial)[0], "2", now, "a");
    expect(funded.balance).toBe("2477000000");
    const refunded = demoResolve(funded, "a", "refunded");
    expect(refunded.balance).toBe(initial.balance);
    expect(refunded.positions[0].status).toBe("refunded");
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
});
