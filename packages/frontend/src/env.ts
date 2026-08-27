/**
 * Every `import.meta.env` read in the app, in one place.
 *
 * Vite inlines these at build time, so they are the *shipped* configuration.
 * Developer mode can override most of them at runtime — see `settings.ts`,
 * which treats the values here as its defaults.
 */

export const ENV_CONTRACTS = {
  registry: import.meta.env.VITE_REGISTRY_ADDRESS ?? "",
  vault: import.meta.env.VITE_VAULT_ADDRESS ?? "",
  demoToken: import.meta.env.VITE_DEMO_TOKEN_ADDRESS ?? "",
} as const;

export const ENV_BACKEND_URL = import.meta.env.VITE_BACKEND_URL ?? "http://localhost:8787";

export const ENV_RPC_URL = import.meta.env.VITE_HSK_RPC_URL ?? "https://testnet.hsk.xyz";

export const ENV_CHAIN_ID_RAW = import.meta.env.VITE_CHAIN_ID ?? "";
