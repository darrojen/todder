import { config } from "./config";
import { readState, registryRead, submitPoke } from "./chain";
import { store } from "./store";
import { initiateVerification } from "./verification";

/**
 * Watches the chain and drives the off-chain half of the lifecycle:
 *
 *   1. Active, deadline approaching  -> first verification attempt ("scheduled")
 *   2. Locked                        -> second verification attempt ("escalation")
 *   3. Distributable                 -> poke() so the transition is on-chain and indexable
 *
 * Watermarks ensure each transition triggers exactly one notification rather
 * than one per poll tick.
 */

/** How far before the deadline to send the first challenge. */
function leadTimeSeconds(interval: number): number {
  return Math.min(Math.floor(interval / 10), 24 * 60 * 60);
}

async function tickOwner(address: string): Promise<void> {
  const state = await readState(address);
  if (state === "Unknown" || state === "None") return;

  const watermark = store.getWatermark(address);
  const alreadyHandled = watermark?.lastState === state;

  if (state === "Active") {
    if (!registryRead) return;

    let checkInDeadline = 0;
    let interval = 0;
    try {
      const [deadline] = await registryRead.deadlinesOf(address);
      checkInDeadline = Number(deadline);
      const plan = await registryRead.planOf(address);
      interval = Number(plan.checkInInterval);
    } catch {
      return;
    }
    if (checkInDeadline === 0) return;

    const now = Math.floor(Date.now() / 1000);
    const dueIn = checkInDeadline - now;
    const lead = leadTimeSeconds(interval);

    // Reset the watermark when comfortably far from the deadline so the next
    // cycle can notify again.
    if (dueIn > lead) {
      if (watermark?.lastState === "Active:notified") store.setWatermark(address, "Active");
      return;
    }

    if (watermark?.lastState === "Active:notified") return;
    if (store.activeChallengeFor(address)) return;

    console.log(`[watcher] ${address} due in ${dueIn}s — sending scheduled proof-of-life challenge`);
    try {
      await initiateVerification(address, "scheduled");
      store.setWatermark(address, "Active:notified");
    } catch (err) {
      console.warn(`[watcher] scheduled challenge for ${address} failed:`, err);
    }
    return;
  }

  if (state === "Locked") {
    // Materialize Active -> Locked on-chain for indexers.
    if (!alreadyHandled) await submitPoke(address);

    if (alreadyHandled) return;
    if (store.activeChallengeFor(address)) {
      store.setWatermark(address, state);
      return;
    }

    console.log(`[watcher] ${address} is LOCKED — sending second (escalation) challenge`);
    try {
      await initiateVerification(address, "escalation");
    } catch (err) {
      console.warn(`[watcher] escalation challenge for ${address} failed:`, err);
    }
    store.setWatermark(address, state);
    return;
  }

  if (state === "Distributable") {
    if (alreadyHandled) return;
    console.log(`[watcher] ${address} is DISTRIBUTABLE — kin may now claim`);
    await submitPoke(address);
    store.setWatermark(address, state);
  }
}

export async function runWatcherOnce(): Promise<void> {
  const owners = store.listOwners();
  for (const owner of owners) {
    try {
      await tickOwner(owner.address);
    } catch (err) {
      console.warn(`[watcher] tick failed for ${owner.address}:`, err);
    }
  }
}

export function startWatcher(): NodeJS.Timeout | undefined {
  if (!registryRead) {
    console.warn("[watcher] REGISTRY_ADDRESS not set — watcher disabled");
    return undefined;
  }

  console.log(`[watcher] polling every ${config.watcherIntervalMs}ms`);
  // Fire once at boot so a freshly started backend catches up immediately.
  void runWatcherOnce();
  return setInterval(() => void runWatcherOnce(), config.watcherIntervalMs);
}
