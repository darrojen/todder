/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_HSK_RPC_URL?: string;
  readonly VITE_REGISTRY_ADDRESS?: string;
  readonly VITE_VAULT_ADDRESS?: string;
  readonly VITE_DEMO_TOKEN_ADDRESS?: string;
  readonly VITE_BACKEND_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
