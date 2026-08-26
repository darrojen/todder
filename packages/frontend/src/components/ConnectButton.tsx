import { useAccount, useConnect, useDisconnect, useChainId, useSwitchChain, useBalance } from "wagmi";
import { formatUnits } from "viem";
import { activeChainId, supportedChains } from "../chains";
import { shortAddress } from "../lib/format";

export function ConnectButton() {
  const { address, isConnected } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { data: balance } = useBalance({ address });

  if (!isConnected) {
    const injectedConnector = connectors[0];
    return (
      <button
        className="btn-primary"
        disabled={isPending || !injectedConnector}
        onClick={() => injectedConnector && connect({ connector: injectedConnector })}
      >
        {isPending ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }

  const wrongChain = chainId !== activeChainId;
  const chainName = supportedChains.find((c) => c.id === chainId)?.name ?? `chain ${chainId}`;

  return (
    <div className="flex items-center gap-2">
      {wrongChain && (
        <button className="btn-danger" onClick={() => switchChain({ chainId: activeChainId })}>
          Switch network
        </button>
      )}
      <div className="panel px-3 py-1.5 text-right leading-tight">
        <div className="mono text-ink-100">{shortAddress(address)}</div>
        <div className="text-[10px] text-ink-400">
          {balance
            ? `${Number(formatUnits(balance.value, balance.decimals)).toFixed(4)} ${balance.symbol}`
            : chainName}
        </div>
      </div>
      <button className="btn-ghost" onClick={() => disconnect()}>
        Disconnect
      </button>
    </div>
  );
}
