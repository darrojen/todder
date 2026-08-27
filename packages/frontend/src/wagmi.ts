import { createConfig, http, type CreateConnectorFn } from "wagmi";
import { coinbaseWallet, injected, walletConnect } from "wagmi/connectors";
import { hardhatLocal, hskMainnet, hskTestnet } from "./chains";

/**
 * WalletConnect needs a project id from https://cloud.reown.com. It is the only
 * connector here that depends on a third-party service, so it is opt-in: without
 * the env var the connector is simply left out rather than throwing at startup.
 */
const walletConnectProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID;

const connectors: CreateConnectorFn[] = [
  /*
   * Fallback for wallets that inject `window.ethereum` without announcing
   * themselves over EIP-6963. Anything that *does* announce is discovered
   * automatically (see `multiInjectedProviderDiscovery` below), so the wallet
   * picker hides this entry when at least one wallet was announced — otherwise
   * MetaMask would show up twice, once by name and once as "Injected".
   */
  injected({ shimDisconnect: true }),

  coinbaseWallet({
    appName: "Todder",
    // "all" lets the SDK use the extension when installed and fall back to the
    // Coinbase smart-wallet popup when it isn't.
    preference: { options: "all" },
  }),
];

if (walletConnectProjectId) {
  connectors.push(
    walletConnect({
      projectId: walletConnectProjectId,
      showQrModal: true,
      metadata: {
        name: "Todder",
        description: "Proof-of-life digital inheritance on HashKey Chain",
        url: typeof window === "undefined" ? "https://todder.local" : window.location.origin,
        icons: [],
      },
    }),
  );
}

export const wagmiConfig = createConfig({
  chains: [hskTestnet, hskMainnet, hardhatLocal],
  connectors,
  /*
   * EIP-6963. This is what makes "MetaMask and other wallets" work without
   * hard-coding a list: every wallet extension that announces itself becomes its
   * own connector, complete with the name and icon it published. Rabby, Phantom,
   * OKX, Brave, Trust and MetaMask all show up through this one flag.
   */
  multiInjectedProviderDiscovery: true,
  transports: {
    [hskTestnet.id]: http(),
    [hskMainnet.id]: http(),
    [hardhatLocal.id]: http(),
  },
});

/** True when the WalletConnect QR option is available in this build. */
export const walletConnectEnabled = Boolean(walletConnectProjectId);

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
