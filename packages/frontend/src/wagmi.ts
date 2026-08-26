import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { hardhatLocal, hskMainnet, hskTestnet } from "./chains";

export const wagmiConfig = createConfig({
  chains: [hskTestnet, hskMainnet, hardhatLocal],
  connectors: [injected()],
  transports: {
    [hskTestnet.id]: http(),
    [hskMainnet.id]: http(),
    [hardhatLocal.id]: http(),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
