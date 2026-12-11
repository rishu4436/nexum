import { afterEach, expect, it, vi } from "vitest";
import { hostSettings } from "./host";

afterEach(() => vi.unstubAllEnvs());

it("keeps both modes available by default for local development", () => {
  vi.stubEnv("NEXUM_HOST_MODE", undefined);
  vi.stubEnv("NEXUM_READ_ONLY", undefined);
  expect(hostSettings()).toMatchObject({ mode: "both", readOnly: false });
});

it("always disables mutations on the dedicated Demo site", () => {
  vi.stubEnv("NEXUM_HOST_MODE", "demo");
  vi.stubEnv("NEXUM_READ_ONLY", "false");
  vi.stubEnv("NEXUM_LIVE_ORIGIN", "https://nexumoncardona.vercel.app/");
  expect(hostSettings()).toMatchObject({ mode: "demo", readOnly: true, liveUrl: "https://nexumoncardona.vercel.app" });
});

it("keeps the dedicated Live site independent and honors its read-only deployment", () => {
  vi.stubEnv("NEXUM_HOST_MODE", "live");
  vi.stubEnv("NEXUM_READ_ONLY", "true");
  vi.stubEnv("NEXUM_DEMO_ORIGIN", "https://nexumoncardona-demo.vercel.app/?demo=1");
  expect(hostSettings()).toMatchObject({ mode: "live", readOnly: true, demoUrl: "https://nexumoncardona-demo.vercel.app" });
});
