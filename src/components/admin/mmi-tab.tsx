import { Cpu, Database, FlaskConical, ShieldCheck } from "lucide-react";
import { MMI_MODELS, MMI_TASK_ROUTES } from "@/lib/mmi/registry";
import { DEFAULT_PROMOTION_THRESHOLDS } from "@/lib/mmi/evaluation";
import type { MmiStatus } from "@/lib/mmi-status.functions";
import manifest from "../../../data/mmi/manifest.json";

const latest = (needle: string) =>
  manifest.benchmarks.find((benchmark) => benchmark.file.includes(needle));

const base48 = latest("0.5b-base-48tok");
const lora48 = latest("0.5b-food-lora-48tok");
const loraFull = latest("0.5b-food-lora-cpu");
const lossBase = manifest.lossEvaluations.find((entry) => entry.file.includes("base-test"));
const lossLora = manifest.lossEvaluations.find((entry) => entry.file.includes("food-lora-test"));
const training = manifest.trainingRuns[0];
const dataset = manifest.datasets;

const READINESS = {
  candidateEvaluationCases: manifest.candidateEvaluationCases,
  verifiedEvaluationCases: manifest.verifiedEvaluationCases,
  localSmokePassed: base48?.passed ?? 0,
  localSmokeTotal: base48?.totalCases ?? 0,
  localSmokeP95Ms: base48?.p95LatencyMs ?? 0,
  productionRoutes: manifest.productionRoutes,
  approvedModels: manifest.approvedModels,
};

export function MmiTab({ parentStatus }: { parentStatus?: MmiStatus | null }) {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">Phase 3 — local experiments; self-hosted path prepared</p>
        <p className="mt-1 text-amber-900">
          A real 0.5B LoRA adapter was trained on CPU and measured against held-out data. It is not
          promoted: the evaluation set has no human-verified cases yet. The self-hosted GPU profile
          is prepared but not approved or verified in production, so Mia and recipe generation keep
          using the existing Gemini/Lovable/Vercel Gateway fallback.
        </p>
      </div>

      {parentStatus ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg">Parent intelligence and router</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Live, privacy-safe status from this server instance. No message text or secrets are
                shown.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                parentStatus.provider.configured
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-amber-100 text-amber-950"
              }`}
            >
              {parentStatus.provider.configured ? "Parent configured" : "Parent not configured"}
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg bg-muted/40 p-3 text-xs">
              <p className="text-muted-foreground">Provider</p>
              <p className="mt-1 font-medium">{parentStatus.provider.label || "none"}</p>
              <p className="mt-1 text-muted-foreground">
                {parentStatus.provider.model || "no model"}
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 p-3 text-xs">
              <p className="text-muted-foreground">Router</p>
              <p className="mt-1 font-medium">
                {parentStatus.routerEnabled ? "deterministic enabled" : "deterministic disabled"}
              </p>
              <p className="mt-1 text-muted-foreground">
                {parentStatus.capabilities.length} capabilities
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 p-3 text-xs">
              <p className="text-muted-foreground">Requests this instance</p>
              <p className="mt-1 font-medium tabular-nums">{parentStatus.telemetry.requests}</p>
              <p className="mt-1 text-muted-foreground">
                {parentStatus.telemetry.deterministic} MMI · {parentStatus.telemetry.parent} parent
              </p>
            </div>
            <div className="rounded-lg bg-muted/40 p-3 text-xs">
              <p className="text-muted-foreground">Fallbacks / errors</p>
              <p className="mt-1 font-medium tabular-nums">
                {parentStatus.telemetry.fallback} / {parentStatus.telemetry.errors}
              </p>
              <p className="mt-1 text-muted-foreground">
                avg {parentStatus.telemetry.averageLatencyMs}ms · max{" "}
                {parentStatus.telemetry.maxLatencyMs}ms
              </p>
            </div>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="pb-2 pr-3 font-medium">Capability</th>
                  <th className="pb-2 pr-3 font-medium">Mode</th>
                  <th className="pb-2 pr-3 font-medium">Safety critical</th>
                  <th className="pb-2 pr-3 font-medium">User context</th>
                  <th className="pb-2 font-medium">Tasks</th>
                </tr>
              </thead>
              <tbody>
                {parentStatus.capabilities.map((capability) => (
                  <tr key={capability.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2 pr-3 font-medium">{capability.label}</td>
                    <td className="py-2 pr-3">{capability.mode}</td>
                    <td className="py-2 pr-3">{capability.safetyCritical ? "yes" : "no"}</td>
                    <td className="py-2 pr-3">{capability.requiresUserContext ? "yes" : "no"}</td>
                    <td className="py-2">{capability.tasks.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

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
            label: "Local 0.5B @ 48 tok",
            value: `${READINESS.localSmokePassed} / ${READINESS.localSmokeTotal}`,
            hint: `p95 ${(READINESS.localSmokeP95Ms / 1000).toFixed(1)}s on CPU`,
          },
          {
            icon: ShieldCheck,
            label: "Held-out SFT loss",
            value:
              lossBase?.meanLoss && lossLora?.meanLoss
                ? `${lossBase.meanLoss.toFixed(2)} → ${lossLora.meanLoss.toFixed(2)}`
                : "not run",
            hint: "Base → LoRA, 24 test examples",
          },
          {
            icon: FlaskConical,
            label: "LoRA training",
            value: training ? `${training.steps} steps` : "not run",
            hint: training
              ? `${training.trainExamples} examples · final loss ${training.finalLoss}`
              : "No local run",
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
        <h3 className="font-display text-lg">Local evidence</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Every row is generated from a real local run in <code>data/mmi/results</code>. Candidate
          cases are not human-verified; the 48-token cap is a latency experiment, not a production
          setting.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="pb-2 pr-3 font-medium">Run</th>
                <th className="pb-2 pr-3 font-medium">Model</th>
                <th className="pb-2 pr-3 font-medium">Cases</th>
                <th className="pb-2 pr-3 font-medium">Pass</th>
                <th className="pb-2 pr-3 font-medium">p95</th>
                <th className="pb-2 pr-3 font-medium">Mean</th>
                <th className="pb-2 font-medium">Cost</th>
              </tr>
            </thead>
            <tbody>
              {manifest.benchmarks.map((benchmark) => (
                <tr key={benchmark.file} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3">
                    <span className="font-medium">
                      {benchmark.file.split("/").pop()?.replace(".json", "")}
                    </span>
                    {benchmark.adapter ? (
                      <span className="block text-[11px] text-muted-foreground">LoRA adapter</span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">{benchmark.model}</td>
                  <td className="py-2 pr-3 tabular-nums">{benchmark.totalCases}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {benchmark.passed}/{benchmark.totalCases}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {((benchmark.p95LatencyMs ?? 0) / 1000).toFixed(1)}s
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {((benchmark.meanLatencyMs ?? 0) / 1000).toFixed(1)}s
                  </td>
                  <td className="py-2 tabular-nums">${(benchmark.costUsd ?? 0).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-display text-lg">Training and data provenance</h3>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg bg-muted/40 p-3 text-xs">
            <p className="font-medium">SFT dataset</p>
            {dataset ? (
              <ul className="mt-2 space-y-1 text-muted-foreground">
                <li>
                  {dataset.validatedRecords} validated recipes · {dataset.rejectedRecords} rejected
                </li>
                <li>
                  Splits: {dataset.splits.train} train / {dataset.splits.validation} validation /{" "}
                  {dataset.splits.test} test
                </li>
                <li>
                  {dataset.sftExamples.train} train examples · {dataset.sftExamples.test} test
                  examples
                </li>
                <li>
                  Source: {dataset.source.name} ({dataset.source.license.toUpperCase()})
                </li>
                <li>{dataset.note}</li>
              </ul>
            ) : (
              <p className="mt-2 text-muted-foreground">No dataset manifest found.</p>
            )}
          </div>
          <div className="rounded-lg bg-muted/40 p-3 text-xs">
            <p className="font-medium">Latest training run</p>
            {training ? (
              <ul className="mt-2 space-y-1 text-muted-foreground">
                <li>{training.model} + LoRA</li>
                <li>
                  {training.steps} steps · {training.trainExamples} examples · final loss{" "}
                  {training.finalLoss}
                </li>
                <li>
                  {training.elapsedSeconds}s · {training.hardware}
                </li>
                <li>{training.licenseNote}</li>
              </ul>
            ) : (
              <p className="mt-2 text-muted-foreground">No training run recorded.</p>
            )}
          </div>
        </div>
        {lossBase && lossLora ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Held-out test loss: base {lossBase.meanLoss} (perplexity {lossBase.perplexity}) → LoRA{" "}
            {lossLora.meanLoss} (perplexity {lossLora.perplexity}). Quality benchmark at 140 tokens:{" "}
            {loraFull?.passed}/{loraFull?.totalCases} for the adapter.
          </p>
        ) : null}
        {lora48 ? (
          <p className="mt-1 text-xs text-muted-foreground">
            48-token adapter run: {lora48.passed}/{lora48.totalCases}; p95{" "}
            {((lora48.p95LatencyMs ?? 0) / 1000).toFixed(1)}s.
          </p>
        ) : null}
      </section>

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

      <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        <h3 className="font-display text-lg text-foreground">Known limitations</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {manifest.limitations.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
