import type { MmiCapabilityId } from "../capabilities";
import type { ParentProviderId } from "./lovable-provider.server";

export type ParentTelemetryEvent = {
  capability: MmiCapabilityId;
  provider: ParentProviderId | "mmi" | "none";
  fallback: boolean;
  ok: boolean;
  latencyMs: number;
  at: string;
};

type ParentTelemetryState = {
  requests: number;
  deterministic: number;
  parent: number;
  fallback: number;
  errors: number;
  totalLatencyMs: number;
  maxLatencyMs: number;
  lastAt: string | null;
  byCapability: Partial<Record<MmiCapabilityId, number>>;
  byProvider: Partial<Record<ParentProviderId | "mmi" | "none", number>>;
};

const state: ParentTelemetryState = {
  requests: 0,
  deterministic: 0,
  parent: 0,
  fallback: 0,
  errors: 0,
  totalLatencyMs: 0,
  maxLatencyMs: 0,
  lastAt: null,
  byCapability: {},
  byProvider: {},
};

/** Privacy-safe in-process counters. No message text, user id or pantry content. */
export function recordParentEvent(event: ParentTelemetryEvent): void {
  state.requests += 1;
  if (event.provider === "mmi") state.deterministic += 1;
  else state.parent += 1;
  if (event.fallback) state.fallback += 1;
  if (!event.ok) state.errors += 1;
  state.totalLatencyMs += Math.max(0, event.latencyMs);
  state.maxLatencyMs = Math.max(state.maxLatencyMs, event.latencyMs);
  state.lastAt = event.at;
  state.byCapability[event.capability] = (state.byCapability[event.capability] ?? 0) + 1;
  state.byProvider[event.provider] = (state.byProvider[event.provider] ?? 0) + 1;
}

export function parentTelemetrySnapshot() {
  return {
    ...state,
    byCapability: { ...state.byCapability },
    byProvider: { ...state.byProvider },
    averageLatencyMs:
      state.requests === 0 ? 0 : Math.round((state.totalLatencyMs / state.requests) * 10) / 10,
  };
}

export function resetParentTelemetryForTests(): void {
  state.requests = 0;
  state.deterministic = 0;
  state.parent = 0;
  state.fallback = 0;
  state.errors = 0;
  state.totalLatencyMs = 0;
  state.maxLatencyMs = 0;
  state.lastAt = null;
  state.byCapability = {};
  state.byProvider = {};
}
