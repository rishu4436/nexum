import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DirectOrder } from "./mainnet-order";

const fixture = vi.hoisted(() => ({
  asset: "29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c64d494e",
  precision: { decimals: 6 as number | null, loading: false },
  routing: vi.fn(() => ({})),
}));

vi.mock("./state", () => ({
  useApp: () => ({ network: "mainnet", health: { providerConfigured: true } }),
  useData: () => ({ data: {asset:fixture.asset, ada:"100000000", min:"5000000000", feeA:30, feeB:30} }),
}));
vi.mock("./exchange-order", () => ({ useOrder: () => ({}) }));
vi.mock("./route-picker", () => ({ useRoutePicker: fixture.routing }));
vi.mock("./token-decimals", () => ({ useTokenDecimals: () => fixture.precision }));

function review(decimals: number | null, loading = false) {
  fixture.precision = {decimals, loading};
  return renderToStaticMarkup(createElement(DirectOrder, {
    asset: fixture.asset, onConnect: () => {}, initialSide:"sell", initialAmount:"1.25", initialAtomic:"1250000",
  }));
}

it("preserves a widget sale quantity across different metadata availability in the popup", () => {
  const verified = review(6);
  expect(verified).toContain('value="1.25"');
  expect(verified).not.toContain("raw units");
  expect(fixture.routing).toHaveBeenLastCalledWith(expect.objectContaining({amount:1250000n}));
  const unknown = review(null);
  expect(unknown).toContain('value="1250000"');
  expect(unknown).toContain("MIN (raw units)");
  expect(fixture.routing).toHaveBeenLastCalledWith(expect.objectContaining({amount:1250000n}));
});

it("does not request a route or show a tentative payout before precision is known", () => {
  const pending = review(null, true);
  expect(pending).not.toContain("Minimum received");
  expect(fixture.routing).toHaveBeenLastCalledWith(expect.objectContaining({enabled:false, amount:null}));
});
