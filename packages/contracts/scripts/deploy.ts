import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Deploys the Bequest protocol.
 *
 *   BequestRegistry  proof-of-life state machine + beneficiary shares
 *   BequestVault     escrow for native HSK and ERC-20s
 *   MockERC20        demo token (local/testnet only)
 *
 * Writes deployments/<network>.json and prints the .env lines to paste.
 */
async function main() {
  const [deployer] = await ethers.getSigners();
  const net = await ethers.provider.getNetwork();

  console.log(`\nNetwork  : ${network.name} (chainId ${net.chainId})`);
  console.log(`Deployer : ${deployer.address}`);
  console.log(`Balance  : ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))}\n`);

  const registry = await ethers.deployContract("BequestRegistry", [deployer.address]);
  await registry.waitForDeployment();
  const registryAddress = await registry.getAddress();
  console.log(`BequestRegistry -> ${registryAddress}`);

  const vault = await ethers.deployContract("BequestVault", [registryAddress]);
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log(`BequestVault    -> ${vaultAddress}`);

  // Grant the relayer role to the backend's wallet if one is configured, so the
  // off-chain 2FA bridge can call relayerCheckIn() without further setup.
  const relayerKey = process.env.RELAYER_PRIVATE_KEY;
  let relayerAddress = deployer.address;
  if (relayerKey) {
    relayerAddress = new ethers.Wallet(relayerKey).address;
    if (relayerAddress.toLowerCase() !== deployer.address.toLowerCase()) {
      const tx = await registry.grantRole(await registry.RELAYER_ROLE(), relayerAddress);
      await tx.wait();
      console.log(`RELAYER_ROLE    -> ${relayerAddress}`);
    }
  } else {
    console.log(`RELAYER_ROLE    -> ${deployer.address} (deployer; no RELAYER_PRIVATE_KEY set)`);
  }

  // Demo token — only on local/testnet, never mainnet.
  let mockToken: string | undefined;
  if (net.chainId !== 177n) {
    const token = await ethers.deployContract("MockERC20", ["Todder Demo USD", "tUSD", 18]);
    await token.waitForDeployment();
    mockToken = await token.getAddress();
    const mintTx = await token.mint(deployer.address, ethers.parseEther("1000000"));
    await mintTx.wait();
    console.log(`MockERC20       -> ${mockToken} (1,000,000 tUSD minted to deployer)`);
  }

  const record = {
    network: network.name,
    chainId: Number(net.chainId),
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    relayer: relayerAddress,
    contracts: {
      BequestRegistry: registryAddress,
      BequestVault: vaultAddress,
      ...(mockToken ? { MockERC20: mockToken } : {}),
    },
  };

  const outDir = path.resolve(__dirname, "../deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${network.name}.json`), JSON.stringify(record, null, 2));

  console.log(`\nSaved deployments/${network.name}.json`);
  console.log(`\n--- paste into your root .env ---`);
  console.log(`REGISTRY_ADDRESS=${registryAddress}`);
  console.log(`VAULT_ADDRESS=${vaultAddress}`);
  console.log(`VITE_REGISTRY_ADDRESS=${registryAddress}`);
  console.log(`VITE_VAULT_ADDRESS=${vaultAddress}`);
  console.log(`VITE_CHAIN_ID=${net.chainId}`);
  if (mockToken) console.log(`VITE_DEMO_TOKEN_ADDRESS=${mockToken}`);
  console.log(`---------------------------------\n`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
