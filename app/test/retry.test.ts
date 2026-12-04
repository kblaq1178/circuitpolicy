import { describe, expect, it } from "vitest";
import { withRetry } from "../src/lib/onchain";

describe("withRetry (bounded read retries)", () => {
  it("returns after a transient failure", async () => {
    let n = 0;
    const v = await withRetry(async () => {
      if (++n < 2) throw new Error("transient");
      return 42;
    }, 3, 1);
    expect(v).toBe(42);
    expect(n).toBe(2);
  });
  it("stops after the bound and rethrows the real error", async () => {
    let n = 0;
    await expect(
      withRetry(async () => {
        n++;
        throw new Error("upstream down");
      }, 3, 1),
    ).rejects.toThrow("upstream down");
    expect(n).toBe(3);
  });
});
