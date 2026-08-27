import cors from "cors";
import express from "express";
import { canRelay, config, hasEmail, hasTwilio } from "./config";
import { canRelayClaims, checkRelayerAuthorisation, relayerWallet } from "./chain";
import { claimRouter } from "./routes/claim";
import { ownersRouter } from "./routes/owners";
import { verifyRouter } from "./routes/verify";
import { startWatcher } from "./watcher";

const app = express();

app.use(cors());
app.use(express.json({ limit: "64kb" }));

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    mockMode: config.mockMode,
    relayerConfigured: canRelay,
    claimRelayConfigured: canRelayClaims,
    relayerAddress: relayerWallet?.address ?? null,
    providers: { twilio: hasTwilio, email: hasEmail },
    registryAddress: config.registryAddress || null,
    vaultAddress: config.vaultAddress || null,
  });
});

/** Lets the frontend discover contract addresses without duplicating .env. */
app.get("/api/config", (_req, res) => {
  res.json({
    registryAddress: config.registryAddress || null,
    vaultAddress: config.vaultAddress || null,
    mockMode: config.mockMode,
  });
});

app.use("/api/owners", ownersRouter);
app.use("/api/verify", verifyRouter);
app.use("/api/claim", claimRouter);

app.use((_req, res) => res.status(404).json({ error: "not found" }));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[http] unhandled error:", err);
  res.status(500).json({ error: "internal server error" });
});

app.listen(config.port, async () => {
  console.log(`\n  Todder verification service — http://localhost:${config.port}`);
  console.log(`  mode        : ${config.mockMode ? "MOCK (no SMS/voice/email sent)" : "LIVE"}`);
  console.log(`  rpc         : ${config.rpcUrl}`);
  console.log(`  registry    : ${config.registryAddress || "(not set)"}`);
  console.log(`  relayer     : ${relayerWallet?.address ?? "(not set)"}`);

  if (config.mockMode) {
    console.log(
      `\n  MOCK_MODE is on: verification codes are printed here and returned in\n` +
        `  the API response. Set MOCK_MODE=false with Twilio/Resend keys to go live.`,
    );
  }

  if (config.registryAddress) {
    console.log(`\n  ${await checkRelayerAuthorisation()}`);
  }

  startWatcher();
  console.log("");
});
