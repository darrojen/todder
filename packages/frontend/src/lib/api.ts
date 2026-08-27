import { getSettings, resolveBackendUrl } from "../settings";

/*
 * Resolved per request, not once at module load: developer mode can repoint the
 * backend URL at runtime and the next call should honour it without a reload.
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${resolveBackendUrl(getSettings())}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });

  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { error: text };
  }

  if (!res.ok) {
    const message = (body as { error?: string })?.error ?? `request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

export interface OwnerStatus {
  address: string;
  hasContactOnFile: boolean;
  channels: string[];
  contactHash?: string;
  state: string;
  deadlines?: { checkInDeadline: number; distributableAt: number };
  pendingVerification: {
    challengeId: string;
    expiresAt: number;
    reason: string;
    order: string[];
  } | null;
}

export interface InitiateResponse {
  challengeId: string;
  expiresAt: number;
  channels: Array<{ kind: string; target: string; position: string; ok: boolean; detail?: string }>;
  singleChannelFallback: boolean;
  mock?: { fullCode: string; parts: Record<string, string | undefined> };
}

export interface HealthResponse {
  ok: boolean;
  mockMode: boolean;
  relayerConfigured: boolean;
  claimRelayConfigured: boolean;
  relayerAddress: string | null;
  providers: { twilio: boolean; email: boolean };
  registryAddress: string | null;
  vaultAddress: string | null;
}

export const api = {
  health: () => request<HealthResponse>("/health"),

  ownerStatus: (address: string) => request<OwnerStatus>(`/api/owners/${address}`),

  contactMessage: (params: { address: string; phone?: string; email?: string }) => {
    const q = new URLSearchParams({ address: params.address });
    if (params.phone) q.set("phone", params.phone);
    if (params.email) q.set("email", params.email);
    return request<{ message: string }>(`/api/owners/contact-message?${q}`);
  },

  saveContact: (body: { address: string; phone?: string; email?: string; signature: string }) =>
    request<{ address: string; contactHash: string; channels: string[]; singleChannelFallback: boolean }>(
      "/api/owners/contact",
      { method: "POST", body: JSON.stringify(body) },
    ),

  initiate: (owner: string, reason: "manual" | "scheduled" | "escalation" = "manual") =>
    request<InitiateResponse>("/api/verify/initiate", {
      method: "POST",
      body: JSON.stringify({ owner, reason }),
    }),

  submit: (body: { challengeId?: string; owner?: string; phonePart?: string; emailPart?: string; code?: string }) =>
    request<{ ok: true; txHash: string; owner: string }>("/api/verify/submit", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  /**
   * Gasless claim: the Kin signs an EIP-712 `Claim` in their wallet (free) and
   * the relayer submits `claimFor`, paying the gas. Funds go to the Kin, so the
   * relayer is trustless here — it can only broadcast what the Kin authorised.
   */
  claimRelay: (body: {
    owner: string;
    asset: string;
    kin: string;
    deadline: string;
    signature: string;
  }) =>
    request<{ ok: true; txHash: string; amount: string }>("/api/claim/relay", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
