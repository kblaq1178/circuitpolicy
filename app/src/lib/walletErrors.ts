/**
 * Readable messages for errors thrown by browser wallets (EIP-1193 providers).
 *
 * Wallets reject requests in different shapes: an Error subclass (MetaMask), a plain `{ code, message }` object
 * (OKX Wallet and others), a nested `{ data: { originalError } }`, or a bare string. `String(error)` on a plain
 * object gives "[object Object]", so every wallet error shown to the user goes through `describeWalletError`.
 */

export interface WalletErrorInfo {
  code?: number;
  message?: string;
}

/** Pulls `code` and `message` out of any wallet error shape. */
export function walletErrorInfo(err: unknown): WalletErrorInfo {
  if (typeof err === "string") return { message: err };
  if (!err || typeof err !== "object") return {};
  const e = err as { code?: unknown; message?: unknown; data?: unknown; cause?: unknown; error?: unknown };
  const nested = [
    (e.data as { originalError?: unknown } | undefined)?.originalError,
    e.cause,
    e.error,
  ].find((x) => x && typeof x === "object");
  const inner = nested ? walletErrorInfo(nested) : {};
  const own = typeof e.code === "number" ? e.code : typeof e.code === "string" && /^-?\d+$/.test(e.code) ? Number(e.code) : undefined;
  const ownMessage = typeof e.message === "string" && e.message.trim() ? e.message.trim() : undefined;
  // -32603 ("internal error") is how some wallets wrap the real error; prefer the wrapped one when it has a code.
  if (own === -32603 && inner.code !== undefined) return { code: inner.code, message: inner.message ?? ownMessage };
  return { code: own ?? inner.code, message: ownMessage ?? inner.message };
}

/** True when the wallet reports that the chain is not added (EIP-3085 / MetaMask code 4902, also nested). */
export function isUnknownChainError(err: unknown): boolean {
  const { code, message } = walletErrorInfo(err);
  return code === 4902 || /unrecognized chain|unknown chain|chain .*not (been )?added|try adding the chain/i.test(message ?? "");
}

type Action = "connect" | "switch" | "add";

const ACTION_TEXT: Record<Action, string> = {
  connect: "connect",
  switch: "switch networks",
  add: "add X Layer to your wallet",
};

/** One actionable sentence for the user, ending with the wallet's own code and message when it has them. */
export function describeWalletError(err: unknown, action: Action = "connect"): string {
  const { code, message } = walletErrorInfo(err);
  const what = ACTION_TEXT[action];
  let text: string;
  switch (code) {
    case 4001:
      text = `You declined the request in your wallet. Click ${action === "connect" ? "Connect" : "the button"} again to retry.`;
      break;
    case -32002:
      text = "Your wallet already has a request waiting. Open the wallet extension, approve or reject it, then try again.";
      break;
    case 4100:
      text = `Your wallet has not authorised this site. Unlock the wallet, approve the connection, then try to ${what} again.`;
      break;
    case 4200:
      text = `Your wallet does not support this request, so it cannot ${what} here. Try another wallet.`;
      break;
    case 4900:
    case 4901:
      text = "Your wallet is not connected to any network. Check the wallet's network setting, then try again.";
      break;
    case 4902:
      text = "Your wallet does not know X Layer yet. Try again to add it (chain id 196).";
      break;
    default:
      text = `Could not ${what}${message ? "" : ": the wallet returned no explanation"}. Unlock your wallet and try again.`;
  }
  const detail = [code !== undefined ? `code ${code}` : undefined, message].filter(Boolean).join(": ");
  return detail ? `${text} (Wallet: ${detail})` : text;
}
