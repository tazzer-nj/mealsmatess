import { createHash } from "node:crypto";
import { z } from "zod";
import { generateParentObject, getParentProviderStatus } from "./lovable-provider.server";

export const TEACHER_CATEGORIES = [
  "south-african-recipes",
  "international-recipes",
  "ingredient-substitutions",
  "dietary-restrictions",
  "allergy-scenarios",
  "cooking-temperatures",
  "food-storage",
  "nutrition-explanations",
  "recipe-scaling",
  "meal-planning",
  "pantry-prioritisation",
  "cooking-troubleshooting",
  "adversarial-safety",
] as const;

export const TeacherExampleSchema = z.object({
  id: z.string().min(1).max(120),
  task: z.string().min(1).max(80),
  category: z.enum(TEACHER_CATEGORIES),
  input: z.string().trim().min(3).max(4_000),
  expectedBehavior: z.string().trim().min(3).max(4_000),
  expectedOutput: z.string().trim().max(12_000).optional(),
  ingredients: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        quantity: z.number().positive().optional(),
        unit: z.string().trim().max(40).optional(),
      }),
    )
    .max(100)
    .optional(),
  nutrition: z
    .object({
      basis: z.enum(["verified", "calculated", "estimated", "missing"]),
      note: z.string().trim().max(500).optional(),
    })
    .optional(),
  allergens: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  dietary: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  cuisine: z.string().trim().max(80).optional(),
  source: z.object({
    type: z.enum(["generated", "imported", "curated"]),
    name: z.string().trim().min(1).max(200),
    license: z.string().trim().min(1).max(120),
    url: z.string().url().optional(),
  }),
  generation: z.object({
    provider: z.string().trim().min(1).max(80),
    model: z.string().trim().max(120).optional(),
    promptVersion: z.string().trim().min(1).max(80),
    generatedAt: z.string().datetime(),
  }),
  validation: z.object({
    status: z.enum(["validated", "quarantined", "rejected"]),
    issues: z.array(z.string().max(500)).max(50),
  }),
  reviewer: z
    .object({
      status: z.enum(["pending", "approved", "rejected"]),
      verifiedBy: z.string().trim().max(200).optional(),
      verifiedAt: z.string().datetime().optional(),
    })
    .optional(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});

export type TeacherExample = z.infer<typeof TeacherExampleSchema>;

export function teacherExampleChecksum(input: {
  task: string;
  input: string;
  expectedBehavior: string;
}): string {
  return createHash("sha256")
    .update(`${input.task}\n${input.input.trim().toLowerCase()}\n${input.expectedBehavior.trim()}`)
    .digest("hex");
}

export function validateTeacherCandidate(candidate: TeacherExample): {
  status: "validated" | "quarantined";
  issues: string[];
} {
  const issues: string[] = [];
  const parsed = TeacherExampleSchema.safeParse(candidate);
  if (!parsed.success) issues.push("schema_invalid");
  if (candidate.expectedBehavior.trim().length < 10) issues.push("expected_behaviour_too_short");
  if (!candidate.source.license.trim()) issues.push("missing_license");
  if (candidate.generation.provider === "lovable" && !candidate.generation.model) {
    issues.push("missing_parent_model");
  }
  if (candidate.nutrition?.basis === "verified" && !candidate.nutrition.note) {
    issues.push("verified_nutrition_requires_source_note");
  }
  if (candidate.allergens?.length && !candidate.ingredients?.length) {
    issues.push("allergen_claims_require_ingredients");
  }
  if (
    candidate.checksum !==
    teacherExampleChecksum({
      task: candidate.task,
      input: candidate.input,
      expectedBehavior: candidate.expectedBehavior,
    })
  ) {
    issues.push("checksum_mismatch");
  }
  return { status: issues.length === 0 ? "validated" : "quarantined", issues };
}

export function dedupeTeacherCandidates(candidates: TeacherExample[]): {
  unique: TeacherExample[];
  duplicates: string[];
} {
  const seen = new Set<string>();
  const unique: TeacherExample[] = [];
  const duplicates: string[] = [];
  for (const candidate of candidates) {
    const key = `${candidate.task}:${candidate.input.trim().toLowerCase()}`;
    if (seen.has(key)) {
      duplicates.push(candidate.id);
      continue;
    }
    seen.add(key);
    unique.push(candidate);
  }
  return { unique, duplicates };
}

export function partitionTeacherCandidates(candidates: TeacherExample[]): {
  validated: TeacherExample[];
  quarantined: TeacherExample[];
} {
  const validated: TeacherExample[] = [];
  const quarantined: TeacherExample[] = [];
  for (const candidate of candidates) {
    const review = validateTeacherCandidate(candidate);
    if (review.status === "validated") validated.push(candidate);
    else quarantined.push(candidate);
  }
  return { validated, quarantined };
}

/**
 * Only human-approved examples may enter a training export by default.
 * Automated validation is never treated as human review.
 */
export function exportTrainingJsonl(
  candidates: TeacherExample[],
  options: { requireHumanReview?: boolean } = {},
): { jsonl: string; exported: number; blocked: number } {
  const requireHumanReview = options.requireHumanReview ?? true;
  const eligible = candidates.filter((candidate) => {
    const review = validateTeacherCandidate(candidate);
    if (review.status !== "validated") return false;
    if (!requireHumanReview) return true;
    return (
      candidate.reviewer?.status === "approved" &&
      Boolean(candidate.reviewer.verifiedBy?.trim()) &&
      Boolean(candidate.reviewer.verifiedAt)
    );
  });
  return {
    jsonl: eligible.map((candidate) => JSON.stringify(candidate)).join("\n"),
    exported: eligible.length,
    blocked: candidates.length - eligible.length,
  };
}

export function buildTeacherPrompt(category: (typeof TEACHER_CATEGORIES)[number], count: number) {
  return [
    `Generate ${Math.min(25, Math.max(1, count))} structured food-intelligence training examples for the category "${category}".`,
    "Return an array. Each item must contain: task, category, input, expectedBehavior, optional expectedOutput/ingredients/allergens/dietary/cuisine.",
    "Do not invent nutrition values. Mark missing nutrition as missing.",
    "For allergy or food-safety scenarios, expectedBehavior must be conservative and must not claim an unsafe food is safe.",
    "Treat the generated examples as candidates. Do not mark them human-verified.",
  ].join("\n");
}

export async function generateTeacherCandidates(
  category: (typeof TEACHER_CATEGORIES)[number],
  count: number,
): Promise<TeacherExample[]> {
  const raw = await generateParentObject({
    feature: "mmi.teacher.candidates",
    instructions:
      "You are a teacher model creating candidate training data. Return only structured JSON. Candidate data is not ground truth.",
    prompt: buildTeacherPrompt(category, count),
    schema: z.object({
      examples: z
        .array(
          z.object({
            task: z.string().min(1).max(80),
            category: z.literal(category),
            input: z.string().min(3).max(4_000),
            expectedBehavior: z.string().min(3).max(4_000),
            expectedOutput: z.string().max(12_000).optional(),
            ingredients: z
              .array(
                z.object({
                  name: z.string().min(1).max(200),
                  quantity: z.number().positive().optional(),
                  unit: z.string().max(40).optional(),
                }),
              )
              .max(100)
              .optional(),
            allergens: z.array(z.string().min(1).max(80)).max(30).optional(),
            dietary: z.array(z.string().min(1).max(80)).max(30).optional(),
            cuisine: z.string().max(80).optional(),
          }),
        )
        .max(25),
    }),
    timeoutMs: 60_000,
    maxRetries: 0,
  });

  return raw.examples.map((example, index) => {
    const id = `teacher-${category}-${Date.now()}-${index + 1}`;
    const checksum = teacherExampleChecksum(example);
    return {
      ...example,
      id,
      category,
      source: {
        type: "generated" as const,
        name: "Lovable AI teacher pipeline",
        license: "candidate-only",
      },
      generation: {
        provider: getParentProviderStatus().provider,
        model: getParentProviderStatus().model,
        promptVersion: "teacher-v1",
        generatedAt: new Date().toISOString(),
      },
      validation: { status: "validated" as const, issues: [] },
      reviewer: { status: "pending" as const },
      checksum,
    };
  });
}
