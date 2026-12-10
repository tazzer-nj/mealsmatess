import { createServerFn } from "@tanstack/react-start";
import { MMI_CAPABILITIES } from "@/lib/mmi/capabilities";
import { isMmiRetrievalEnabled } from "@/lib/mmi/retrieval.server";
import {
  getParentProviderStatus,
  probeParentProvider,
} from "@/lib/mmi/parent/lovable-provider.server";
import { parentTelemetrySnapshot } from "@/lib/mmi/parent/parent-telemetry.server";
import { requireFirebaseAuth } from "@/lib/firebase-auth-middleware";
import manifest from "../../data/mmi/manifest.json";

export type MmiStatus = {
  provider: ReturnType<typeof getParentProviderStatus>;
  routerEnabled: boolean;
  capabilities: Array<{
    id: string;
    label: string;
    mode: string;
    tasks: string[];
    safetyCritical: boolean;
    requiresUserContext: boolean;
    confidenceThreshold: number;
  }>;
  telemetry: ReturnType<typeof parentTelemetrySnapshot>;
  evaluation: {
    candidateEvaluationCases: number;
    verifiedEvaluationCases: number;
    approvedModels: number;
    productionRoutes: number;
  };
  generatedAt: string;
};

async function assertAdmin(userId: string) {
  const { isAdmin } = await import("@/lib/marketplace.server");
  if (!(await isAdmin(userId))) throw new Error("Admin access required.");
}

export const getMmiStatus = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }): Promise<MmiStatus> => {
    await assertAdmin(context.userId);
    return {
      provider: getParentProviderStatus(),
      routerEnabled: isMmiRetrievalEnabled(),
      capabilities: MMI_CAPABILITIES.map((capability) => ({
        id: capability.id,
        label: capability.label,
        mode: capability.mode,
        tasks: capability.tasks,
        safetyCritical: capability.safetyCritical,
        requiresUserContext: capability.requiresUserContext,
        confidenceThreshold: capability.confidenceThreshold,
      })),
      telemetry: parentTelemetrySnapshot(),
      evaluation: {
        candidateEvaluationCases: manifest.candidateEvaluationCases,
        verifiedEvaluationCases: manifest.verifiedEvaluationCases,
        approvedModels: manifest.approvedModels,
        productionRoutes: manifest.productionRoutes,
      },
      generatedAt: new Date().toISOString(),
    };
  });

export const probeMmiParent = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    return probeParentProvider();
  });
