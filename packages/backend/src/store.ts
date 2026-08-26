import * as fs from "fs";
import * as path from "path";
import { config } from "./config";

/**
 * Contact details for an Owner. Deliberately stored OFF-CHAIN: the chain only
 * holds keccak256(phone|email|salt) so a public contract never leaks a phone
 * number or email address.
 */
export interface OwnerRecord {
  address: string; // lowercase
  phone?: string;
  email?: string;
  salt: string;
  contactHash: string;
  createdAt: string;
  updatedAt: string;
}

export type ChallengeChannel = "phone" | "email";

export interface Challenge {
  id: string;
  owner: string; // lowercase
  /** Code halves per channel. Concatenated in `order` they form the full code. */
  parts: Record<ChallengeChannel, string | undefined>;
  order: ChallengeChannel[];
  fullCode: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  consumed: boolean;
  /** "scheduled" (interval elapsed) or "escalation" (second attempt while Locked). */
  reason: "manual" | "scheduled" | "escalation";
  deliveries: Array<{ channel: ChallengeChannel; target: string; ok: boolean; detail?: string }>;
}

interface Shape {
  owners: Record<string, OwnerRecord>;
  challenges: Record<string, Challenge>;
  /** owner -> last state the watcher acted on, so it doesn't re-notify each tick. */
  watermarks: Record<string, { lastState: string; lastNotifiedAt: number }>;
}

const empty: Shape = { owners: {}, challenges: {}, watermarks: {} };

/**
 * Tiny JSON-file store. Chosen over SQLite so the project installs with zero
 * native build tooling; the dataset here is a handful of contact records.
 */
class Store {
  private data: Shape = structuredClone(empty);
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
        this.data = { ...structuredClone(empty), ...raw };
      }
    } catch (err) {
      console.warn(`[store] could not read ${this.file}, starting empty:`, err);
      this.data = structuredClone(empty);
    }
  }

  private flush() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }

  // ------------------------------------------------------------------- owners

  upsertOwner(record: Omit<OwnerRecord, "createdAt" | "updatedAt">): OwnerRecord {
    const key = record.address.toLowerCase();
    const now = new Date().toISOString();
    const existing = this.data.owners[key];
    const next: OwnerRecord = {
      ...record,
      address: key,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.data.owners[key] = next;
    this.flush();
    return next;
  }

  getOwner(address: string): OwnerRecord | undefined {
    return this.data.owners[address.toLowerCase()];
  }

  listOwners(): OwnerRecord[] {
    return Object.values(this.data.owners);
  }

  // --------------------------------------------------------------- challenges

  putChallenge(challenge: Challenge): Challenge {
    this.data.challenges[challenge.id] = challenge;
    this.flush();
    return challenge;
  }

  getChallenge(id: string): Challenge | undefined {
    return this.data.challenges[id];
  }

  /** Most recent live (unconsumed, unexpired) challenge for an owner. */
  activeChallengeFor(owner: string): Challenge | undefined {
    const key = owner.toLowerCase();
    const now = Date.now();
    return Object.values(this.data.challenges)
      .filter((c) => c.owner === key && !c.consumed && c.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
  }

  updateChallenge(id: string, patch: Partial<Challenge>): Challenge | undefined {
    const existing = this.data.challenges[id];
    if (!existing) return undefined;
    const next = { ...existing, ...patch };
    this.data.challenges[id] = next;
    this.flush();
    return next;
  }

  // --------------------------------------------------------------- watermarks

  getWatermark(owner: string) {
    return this.data.watermarks[owner.toLowerCase()];
  }

  setWatermark(owner: string, lastState: string) {
    this.data.watermarks[owner.toLowerCase()] = { lastState, lastNotifiedAt: Date.now() };
    this.flush();
  }
}

export const store = new Store(config.databasePath);
