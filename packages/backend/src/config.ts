import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback;
  return value.toLowerCase() === "true" || value === "1";
}

export const config = {
  port: num(process.env.PORT, 8787),

  /**
   * MOCK_MODE keeps the whole flow runnable with zero third-party accounts:
   * no Twilio/Resend calls are made, codes are logged to the console and
   * echoed back in the API response. Defaults to ON so `npm run dev` works
   * out of the box.
   */
  mockMode: bool(process.env.MOCK_MODE, true),

  /**
   * RPC_URL wins so local development can point at `hardhat node` without
   * clobbering the HSK endpoints the deploy scripts read.
   */
  rpcUrl: process.env.RPC_URL || process.env.HSK_TESTNET_RPC_URL || "http://127.0.0.1:8545",
  relayerPrivateKey: process.env.RELAYER_PRIVATE_KEY || "",
  registryAddress: process.env.REGISTRY_ADDRESS || "",
  vaultAddress: process.env.VAULT_ADDRESS || "",

  databasePath: process.env.DATABASE_PATH || path.resolve(__dirname, "../data/todder.json"),

  codeTtlMinutes: num(process.env.CODE_TTL_MINUTES, 30),
  maxCodeAttempts: num(process.env.MAX_CODE_ATTEMPTS, 5),
  watcherIntervalMs: num(process.env.WATCHER_INTERVAL_MS, 30_000),

  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || "",
    authToken: process.env.TWILIO_AUTH_TOKEN || "",
    fromNumber: process.env.TWILIO_FROM_NUMBER || "",
  },

  email: {
    resendApiKey: process.env.RESEND_API_KEY || "",
    from: process.env.EMAIL_FROM || "no-reply@example.com",
  },
} as const;

export const hasTwilio = Boolean(
  config.twilio.accountSid && config.twilio.authToken && config.twilio.fromNumber,
);
export const hasEmail = Boolean(config.email.resendApiKey);

/** True when the relayer can actually submit `relayerCheckIn` transactions. */
export const canRelay = Boolean(config.relayerPrivateKey && config.registryAddress);
