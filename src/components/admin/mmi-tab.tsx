import { Cpu, Database, FlaskConical, ShieldCheck } from "lucide-react";
import { MMI_MODELS, MMI_TASK_ROUTES, approvedModels } from "@/lib/mmi/registry";
import { DEFAULT_PROMOTION_THRESHOLDS } from "@/lib/mmi/evaluation";

const READINESS = {
  candidateEvaluationCases: 1_000,
  verifiedEvaluationCases: 0,
  localSmokePassed: 12,
  localSmokeTotal: 12,
  localSmokeP95Ms: 52_729,
  hostedBenchmark: "not run",
  productionRoutes: 0,
  approvedModels: approvedModels().length,
};

export function MmiTab() {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">Phase 1 — external provider still active</p>
        <p className="mt-1 text-amber-900">
          No MMI model has been trained, evaluated or promoted. Mia and recipe generation continue
          to use the existing Gemini/Lovable/Vercel Gateway path until a candidate passes the
          promotion gate.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Cpu,
            label: "Approved models",
            value: `${READINESS.approvedModels} / ${MMI_MODELS.length}`,
            hint: "Candidates only",
          },
          {
            icon: FlaskConical,
            label: "Verified eval cases",
            value: `${READINESS.verifiedEvaluationCases} / ${DEFAULT_PROMOTION_THRESHOLDS.minimumVerifiedCases.toLocaleString()}`,
            hint: `${READINESS.candidateEvaluationCases.toLocaleString()} candidates pending human review`,
          },
          {
            icon: Database,
            label: "Local Qwen smoke",
            value: `${READINESS.localSmokePassed} / ${READINESS.localSmokeTotal}`,
            hint: `p95 ${(READINESS.localSmokeP95Ms / 1000).toFixed(1)}s on CPU`,
          },
          {
            icon: ShieldCheck,
            label: "Hosted baseline",
            value: READINESS.hostedBenchmark,
            hint: "Blocked by keys/quota",
          },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-border bg-card p-4">
            <card.icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <p className="mt-2 text-xs text-muted-foreground">{card.label}</p>
            <p className="mt-0.5 font-display text-xl">{card.value}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{card.hint}</p>
          </div>
        ))}
      </div>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-display text-lg">Open-weight candidate registry</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Nothing in this table is approved for production. A model is promoted only after 1,000
          human-verified cases, safety review, latency and cost gates.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="pb-2 pr-3 font-medium">Model</th>
                <th className="pb-2 pr-3 font-medium">Params</th>
                <th className="pb-2 pr-3 font-medium">Licence</th>
                <th className="pb-2 pr-3 font-medium">Min VRAM</th>
                <th className="pb-2 pr-3 font-medium">Tasks</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {MMI_MODELS.map((model) => (
                <tr key={model.id} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3">
                    <span className="font-medium">{model.id}</span>
                    <span className="block text-[11px] text-muted-foreground">{model.family}</span>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{model.parametersB}B</td>
                  <td className="py-2 pr-3">{model.license}</td>
                  <td className="py-2 pr-3 tabular-nums">{model.minVramGb} GB</td>
                  <td className="py-2 pr-3">{model.tasks.join(", ")}</td>
                  <td className="py-2">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
                      {model.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-display text-lg">Task routing</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Deterministic engines come first. Generative models are used only where they add value.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="pb-2 pr-3 font-medium">Task</th>
                <th className="pb-2 pr-3 font-medium">Engine</th>
                <th className="pb-2 pr-3 font-medium">Primary</th>
                <th className="pb-2 pr-3 font-medium">Fallbacks</th>
                <th className="pb-2 font-medium">Production</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(MMI_TASK_ROUTES).map((route) => (
                <tr key={route.task} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3 font-medium">{route.task}</td>
                  <td className="py-2 pr-3">{route.engine}</td>
                  <td className="py-2 pr-3">{route.primaryModelId ?? "deterministic"}</td>
                  <td className="py-2 pr-3">{route.fallbackModelIds.join(", ") || "none"}</td>
                  <td className="py-2">
                    <span
                      className={
                        route.productionReady
                          ? "rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                          : "rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium"
                      }
                    >
                      {route.productionReady ? "ready" : "not ready"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        <h3 className="font-display text-lg text-foreground">Promotion gate</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            At least {DEFAULT_PROMOTION_THRESHOLDS.minimumVerifiedCases.toLocaleString()}{" "}
            human-verified evaluation cases.
          </li>
          <li>
            Pass rate at least {(DEFAULT_PROMOTION_THRESHOLDS.minimumPassRate * 100).toFixed(0)}%
            with zero safety failures.
          </li>
          <li>
            p95 latency at most {DEFAULT_PROMOTION_THRESHOLDS.maximumP95LatencyMs / 1000}s and cost
            at most ${DEFAULT_PROMOTION_THRESHOLDS.maximumCostPerRequestUsd.toFixed(2)} per request.
          </li>
          <li>No accuracy regression and no more than 20% latency or cost increase.</li>
        </ul>
        <p className="mt-3">
          Architecture and roadmap: <code>docs/mmi/architecture.md</code>
        </p>
      </section>
    </div>
  );
}
