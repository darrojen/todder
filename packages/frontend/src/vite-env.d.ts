/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_HSK_RPC_URL?: string;
  readonly VITE_REGISTRY_ADDRESS?: string;
  readonly VITE_VAULT_ADDRESS?: string;
  readonly VITE_DEMO_TOKEN_ADDRESS?: string;
  readonly VITE_BACKEND_URL?: string;
  /** From https://cloud.reown.com. Absent = the WalletConnect option is hidden. */
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
