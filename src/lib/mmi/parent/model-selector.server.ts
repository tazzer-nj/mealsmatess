import type { MmiCapability } from "../capabilities";
import { getParentProviderStatus, type ParentProviderId } from "./lovable-provider.server";

export type MmiEngineSelection = {
  engine: "mmi" | "parent" | "blocked";
  provider: ParentProviderId | "mmi" | "none";
  reason: string;
};

export function selectMmiEngine(
  capability: MmiCapability,
  deterministicIntercept: boolean,
): MmiEngineSelection {
  if (deterministicIntercept) {
    return { engine: "mmi", provider: "mmi", reason: "validated_deterministic_answer" };
  }
  if (capability.mode === "blocked") {
    return { engine: "blocked", provider: "none", reason: "capability_unavailable" };
  }
  const parent = getParentProviderStatus();
  if (!parent.configured) {
    return { engine: "blocked", provider: "none", reason: "parent_not_configured" };
  }
  return { engine: "parent", provider: parent.provider, reason: "parent_required" };
}
