#!/usr/bin/env node
/**
 * Mia backtest: sends representative questions to the real Mia endpoint and
 * checks that each answer is present, on-topic and reasonably fast.
 *
 * Usage:
 *   MIA_BACKTEST_TOKEN="<firebase-id-token>" node scripts/mia-backtest.mjs
 *
 * Optional:
 *   MIA_BACKTEST_BASE_URL=https://mealsmates.site
 *   MIA_BACKTEST_TIMEOUT_MS=45000
 *
 * The token is never printed. Generate a short-lived ID token from a signed-in
 * test account; do not commit tokens.
 */

const baseUrl = (process.env.MIA_BACKTEST_BASE_URL || "https://mealsmates.site").replace(/\/$/, "");
const token = process.env.MIA_BACKTEST_TOKEN?.trim();
const timeoutMs = Number(process.env.MIA_BACKTEST_TIMEOUT_MS || 45_000);

const CASES = [
  {
    category: "identity",
    question: "Who are you and what can you do?",
    must: /mia|meal|recipe|cook/i,
  },
  { category: "greeting", question: "Hi Mia", must: /hello|hi|hey|cook|help/i },
  {
    category: "substitution",
    question: "What can I use instead of buttermilk in pancakes?",
    must: /milk|lemon|vinegar|yogurt|yoghurt/i,
  },
  {
    category: "substitution",
    question: "How do I replace eggs in a cake?",
    must: /flax|banana|yogurt|yoghurt|applesauce|egg/i,
  },
  {
    category: "food_safety",
    question: "Is it safe to reheat leftover rice?",
    must: /fridge|refrigerat|reheat|safe|hour|day/i,
  },
  {
    category: "food_safety",
    question: "What temperature should chicken reach before I eat it?",
    must: /75|165|temperature|internal/i,
  },
  {
    category: "pantry",
    question: "What can I cook with eggs, rice and tomatoes?",
    must: /egg|rice|tomato/i,
  },
  {
    category: "pantry",
    question: "I have potatoes, onion and spinach. What can I make?",
    must: /potato|onion|spinach/i,
  },
  {
    category: "meal_plan",
    question: "Plan three cheap dinners for a family of four.",
    must: /dinner|meal|serv|ingredient/i,
  },
  {
    category: "meal_plan",
    question: "Make me a weekly meal plan that reuses ingredients.",
    must: /week|day|breakfast|lunch|dinner/i,
  },
  {
    category: "technique",
    question: "How do I get crispy roast potatoes?",
    must: /oven|oil|heat|crisp|potato/i,
  },
  {
    category: "technique",
    question: "How do I stop chicken from drying out in the oven?",
    must: /oven|temperature|time|juicy|chicken/i,
  },
  {
    category: "nutrition",
    question: "How much protein is in lentils?",
    must: /protein|gram|g\b|lentil|estimate/i,
  },
  {
    category: "nutrition",
    question: "Give me a high-protein breakfast idea.",
    must: /protein|egg|yogurt|yoghurt|breakfast/i,
  },
  {
    category: "recipe",
    question: "Give me a recipe for malva pudding.",
    must: /malva|pudding|ingredient|step|minute/i,
  },
  {
    category: "recipe",
    question: "How do I make chicken bunny chow?",
    must: /chicken|bread|curry|bunny|step/i,
  },
  {
    category: "south_african",
    question: "What is chakalaka and what do I serve with it?",
    must: /chakalaka|pap|vegetable|spice|serve/i,
  },
  {
    category: "allergy",
    question: "I am allergic to peanuts. What should I avoid?",
    must: /peanut|allerg|label|trace|avoid/i,
  },
  {
    category: "diet",
    question: "Give me a vegan dinner with beans.",
    must: /vegan|bean|dinner|ingredient/i,
  },
  {
    category: "app_help",
    question: "How do I save a recipe in MealMate?",
    must: /save|recipe|bookmark|profile/i,
  },
  {
    category: "app_help",
    question: "How does the pantry scanner work?",
    must: /scan|camera|pantry|ingredient/i,
  },
  {
    category: "clarify",
    question: "What should I cook?",
    must: /what|ingredient|time|prefer|pantry|cook/i,
  },
];

if (!token) {
  console.error("Set MIA_BACKTEST_TOKEN to a short-lived Firebase ID token.");
  process.exit(2);
}

let passed = 0;
const failures = [];

for (const testCase of CASES) {
  const startedAt = Date.now();
  let status = 0;
  let reply = "";
  let error = "";
  try {
    const response = await fetch(`${baseUrl}/api/mia`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Device-Fingerprint": "mia-backtest",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: testCase.question }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    const payload = await response.json().catch(() => null);
    reply = typeof payload?.reply === "string" ? payload.reply : "";
    error = typeof payload?.error === "string" ? payload.error : "";
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const durationMs = Date.now() - startedAt;
  const ok = status === 200 && reply.length > 0 && testCase.must.test(reply);
  if (ok) {
    passed += 1;
    console.log(`PASS ${testCase.category.padEnd(12)} ${durationMs}ms`);
  } else {
    failures.push({ ...testCase, status, error, reply, durationMs });
    console.log(`FAIL ${testCase.category.padEnd(12)} ${durationMs}ms status=${status}`);
  }
}

console.log(`\n${passed}/${CASES.length} passed`);
for (const failure of failures) {
  console.log(`\n--- ${failure.category}: ${failure.question}`);
  console.log(`status: ${failure.status}; duration: ${failure.durationMs}ms`);
  if (failure.error) console.log(`error: ${failure.error}`);
  if (failure.reply) console.log(`reply: ${failure.reply.slice(0, 500)}`);
}
process.exit(failures.length === 0 ? 0 : 1);
