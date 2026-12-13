import { expect, it } from "vitest";
import { formatToken, parseToken } from "./token-units";
import { calculate, type Pool } from "./swap";
import { priceOf } from "./markets";

it("round-trips the exact atomic quantity even above safe integer range", () => {
  const largest = 99_999_999_999_999_999n;
  for (const places of [null, 0, 1, 6, 8, 19]) {
    const display = formatToken(largest, places);
    expect(parseToken(display.replaceAll(",", ""), places)).toBe(largest);
  }
  expect(formatToken("1020000000", 6)).toBe("1,020");
  expect(formatToken("1000300", 6)).toBe("1.0003");
  expect(formatToken("1", 19)).toBe("0.0000000000000000001");
  expect(formatToken("0", 6)).toBe("0");
  expect(formatToken("1500000", null)).toBe("1,500,000");
});

it("rejects unsupported scales, rounding, excess precision and overflows", () => {
  for (const invalid of ["", "0", "-1", "1e6", "1.", "1.2345678", "1,000", "100000000000"]) {
    expect(parseToken(invalid, 6)).toBeNull();
  }
  expect(parseToken("1", 20)).toBeNull();
  expect(parseToken("1.1", 0)).toBeNull();
  expect(parseToken("1.1", null)).toBeNull();
  expect(parseToken("123", null)).toBe(123n);
});

it("quotes in atomic units while scaling token reserves, spot prices, and payouts", () => {
  const pool: Pool = { asset:"ab".repeat(28), ada:"500000000", min:"100000000000", feeA:30, feeB:30, ref:"x", observedAt:1 };
  expect(priceOf(pool, 8)).toBe(0.5);
  expect(priceOf(pool, null)).toBe(0.000000005);
  const sell = parseToken("1.23456789", 8)!;
  expect(sell).toBe(123456789n);
  const quote = calculate(pool, "token", sell, 50)!;
  expect(parseToken(formatToken(quote.expected, 6), 6)).toBe(BigInt(quote.expected));
  expect(parseToken(formatToken(sell, null).replaceAll(",", ""), null)).toBe(sell);
  const buy = calculate(pool, "tADA", parseToken("2.5", 6)!, 50)!;
  expect(parseToken(formatToken(buy.minimum, 8), 8)).toBe(BigInt(buy.minimum));
});
