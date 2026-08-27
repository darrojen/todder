import { defineChain } from "viem";

import { ENV_CHAIN_ID_RAW, ENV_RPC_URL } from "./env";

/**
 * HashKey Chain — an OP Stack L2 whose native gas token is HSK, not ETH.
 * That distinction matters: every "native balance" in this app is HSK.
 */
export const hskTestnet = defineChain({
  id: 133,
  name: "HashKey Chain Testnet",
  nativeCurrency: { name: "HashKey Platform Token", symbol: "HSK", decimals: 18 },
  rpcUrls: {
    default: { http: [ENV_RPC_URL] },
  },
  blockExplorers: {
    default: {
      name: "HashKey Testnet Explorer",
      url: "https://hashkeychain-testnet-explorer.alt.technology",
    },
  },
  testnet: true,
});

export const hskMainnet = defineChain({
  id: 177,
  name: "HashKey Chain",
  nativeCurrency: { name: "HashKey Platform Token", symbol: "HSK", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://mainnet.hsk.xyz"] },
  },
  blockExplorers: {
    default: { name: "HashKey Explorer", url: "https://explorer.hsk.xyz" },
  },
});

/** Local Hardhat node, for development. */
export const hardhatLocal = defineChain({
  id: 31337,
  name: "Hardhat Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
  testnet: true,
});

export const supportedChains = [hskTestnet, hskMainnet, hardhatLocal] as const;

/** The id of one of `supportedChains` — wagmi's hooks want the literal union, not `number`. */
export type SupportedChainId = (typeof supportedChains)[number]["id"];

function parseChainId(raw: string | undefined): SupportedChainId {
  const parsed = Number(raw ?? 133);
  const match = supportedChains.find((c) => c.id === parsed);
  return match ? match.id : hskTestnet.id;
}

/**
 * The chain this build was configured for. Developer mode can override it at
 * runtime, so application code should read `useTargetChain()` from
 * `settings.ts` rather than this — it is the default, not the answer.
 */
export const activeChainId = parseChainId(ENV_CHAIN_ID_RAW || undefined);

export function chainName(chainId: number): string {
  return supportedChains.find((c) => c.id === chainId)?.name ?? `chain ${chainId}`;
}

export function explorerTxUrl(chainId: number, hash: string): string {
  const chain = supportedChains.find((c) => c.id === chainId);
  const base = chain?.blockExplorers?.default.url;
  return base ? `${base}/tx/${hash}` : "";
}
