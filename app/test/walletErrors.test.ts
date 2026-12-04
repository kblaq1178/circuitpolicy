import { describe, expect, it } from "vitest";
import { describeWalletError, isUnknownChainError, walletErrorInfo } from "../src/lib/walletErrors";

describe("wallet error messages (never [object Object])", () => {
  const shapes: [string, unknown][] = [
    ["plain object (OKX-style)", { code: 4001, message: "User rejected the request." }],
    ["Error subclass (MetaMask-style)", Object.assign(new Error("User rejected the request."), { code: 4001 })],
    ["nested originalError", { code: -32603, message: "Internal error", data: { originalError: { code: 4001, message: "User denied" } } }],
  ];
  it.each(shapes)("%s", (_, err) => {
    const text = describeWalletError(err);
    expect(text).not.toContain("[object Object]");
    expect(text).toMatch(/declined|Could not connect/);
    expect(text).toMatch(/Wallet: code/);
  });

  it("pending request (-32002) says what to do", () => {
    expect(describeWalletError({ code: -32002, message: "Already processing eth_requestAccounts. Please wait." })).toMatch(
      /already has a request waiting.*Open the wallet extension/,
    );
  });

  it("unknown shapes still produce a sentence", () => {
    for (const e of [{}, null, undefined, 42, { foo: "bar" }]) {
      const text = describeWalletError(e);
      expect(text).toMatch(/^Could not connect: the wallet returned no explanation/);
      expect(text).not.toContain("[object");
    }
    expect(describeWalletError("boom")).toBe("Could not connect. Unlock your wallet and try again. (Wallet: boom)");
  });

  it("reads string codes and nested codes", () => {
    expect(walletErrorInfo({ code: "4001" }).code).toBe(4001);
    expect(walletErrorInfo({ message: "x", data: { originalError: { code: 4902 } } }).code).toBe(4902);
  });

  it("recognises an unknown-chain error in its common shapes", () => {
    expect(isUnknownChainError({ code: 4902 })).toBe(true);
    expect(isUnknownChainError({ code: -32603, data: { originalError: { code: 4902 } } })).toBe(true);
    expect(isUnknownChainError({ code: -32603, message: "Unrecognized chain ID \"0xc4\". Try adding the chain using wallet_addEthereumChain first." })).toBe(true);
    expect(isUnknownChainError({ code: 4001 })).toBe(false);
  });
});
