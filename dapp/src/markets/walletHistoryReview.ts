import type { MarketWalletEntry } from "../../../market-client/marketWallet.mjs";

export type WalletReview = { available: boolean; entry: MarketWalletEntry | null };

type WalletReader = {
  capabilities(): Promise<{ usable: boolean }>;
  list(): Promise<MarketWalletEntry[]>;
};

// A completed, empty wallet history and an unreadable one have different
// consequences: only the former can offer to prepare a new intent.
export async function refreshWalletReview(
  wallet: WalletReader,
  publish: (review: WalletReview | null) => void,
) {
  publish(null);
  const caps = await wallet.capabilities();
  const entries = await wallet.list();
  const review = { available: caps.usable, entry: entries[0] ?? null };
  publish(review);
  return review;
}
