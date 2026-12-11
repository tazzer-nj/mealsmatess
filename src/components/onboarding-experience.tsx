import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChefHat,
  Clock,
  Flame,
  Heart,
  Globe,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Salad,
  Sparkles,
  Target,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { RecipeImage } from "@/components/recipe-image";
import { ChefMascot } from "@/components/chef-mascot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "react-i18next";
import { useSession } from "@/hooks/use-session";
import { APP_LANGUAGES, normalizeAppLanguage } from "@/lib/i18n";
import { scanOnboardingIngredients, generateRecipe } from "@/lib/ai.functions";
import { getRecipeCatalogEntry } from "@/lib/recipe-catalog.functions";
import { withTimeout } from "@/lib/async-timeout";
import {
  EMPTY_PREFERENCES,
  hasSeenTour,
  readLocalPreferences,
  writeLocalPreferences,
  type FoodPreferences,
} from "@/lib/preferences";
import { getMyPreferences, saveMyPreferences } from "@/lib/preferences.functions";
import { writeClientProfilePreferences } from "@/lib/client-profile-prefs";
import {
  clearOnboardingDraft,
  readOnboardingDraft,
  saveOnboardingDraft,
} from "@/lib/onboarding-progress";
import {
  isRecentlyCreatedAccount,
  readFlowProgressCache,
  writeFlowProgressCache,
} from "@/lib/flow-controller";
import { buildPersonalisationProfile } from "@/lib/personalisation";
import { resolvePostAuthDestination } from "@/lib/auth-destination";
import {
  detectClientCountry,
  detectClientPlatform,
  dispatchAnalyticsEvent,
} from "@/lib/analytics-events";
import { firebaseData } from "@/lib/firebase-data";
import { recipesByCategoryQuery, type RecipeRecord } from "@/lib/queries";
import { toUserFacingError } from "@/lib/user-facing-errors";

const TOTAL_STEPS = 3;
const RECIPE_TARGET = 3;
const MAX_INGREDIENTS = 12;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const PROBLEMS = [
  {
    id: "dont-know",
    label: "Don't know what to cook",
    description: "Turn what you have into a plan.",
    icon: UtensilsCrossed,
  },
  {
    id: "eat-healthier",
    label: "Eat healthier",
    description: "Build meals that make you feel good.",
    icon: Salad,
  },
  {
    id: "save-money",
    label: "Save money",
    description: "Cook more at home, spend less on takeaway.",
    icon: Wallet,
  },
  {
    id: "waste-less",
    label: "Waste less food",
    description: "Use the ingredients already in your kitchen.",
    icon: Target,
  },
] as const;

const INGREDIENT_SUGGESTIONS = [
  "chicken",
  "rice",
  "tomatoes",
  "spinach",
  "eggs",
  "onion",
  "potatoes",
  "garlic",
  "pasta",
  "cheese",
  "beans",
  "carrots",
  "milk",
  "bread",
];

type ProblemId = (typeof PROBLEMS)[number]["id"];
type RecipeIngredient = { name: string; quantity?: string };

function problemIdFromLabel(label: string): ProblemId | null {
  return PROBLEMS.find((problem) => problem.label === label)?.id ?? null;
}

function prefsForProblems(labels: string[], base: FoodPreferences): FoodPreferences {
  const ids = labels.map(problemIdFromLabel).filter((id): id is ProblemId => Boolean(id));
  const goals = new Set<string>();
  const challenges = new Set<string>();
  const healthGoals = new Set<string>();

  if (ids.includes("dont-know")) {
    goals.add("Discover new recipes.");
    challenges.add("I never know what to cook.");
  }
  if (ids.includes("eat-healthier")) {
    goals.add("Eat healthier.");
    healthGoals.add("Eat more balanced meals.");
  }
  if (ids.includes("save-money")) {
    goals.add("Save money on food.");
  }
  if (ids.includes("waste-less")) {
    goals.add("Reduce food waste.");
    challenges.add("I waste groceries.");
  }

  const nextGoals = Array.from(goals);
  return {
    ...base,
    goals: nextGoals,
    goal: nextGoals[0] ?? null,
    challenges: Array.from(challenges),
    health_goals: Array.from(healthGoals),
    onboarding_problems: labels,
  };
}

function problemLabelsFromPreferences(prefs: FoodPreferences): string[] {
  const labels = new Set<string>();
  if (prefs.challenges?.includes("I never know what to cook.")) {
    labels.add("Don't know what to cook");
  }
  if (prefs.challenges?.includes("I waste groceries.")) labels.add("Waste less food");
  if (prefs.goals?.includes("Eat healthier.")) labels.add("Eat healthier");
  if (prefs.goals?.includes("Save money on food.")) labels.add("Save money");
  return Array.from(labels);
}

function readIngredients(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object" && "name" in item) {
        return String((item as { name?: unknown }).name ?? "").trim();
      }
      return "";
    })
    .filter(Boolean)
    .slice(0, MAX_INGREDIENTS);
}

function recipeIngredients(value: unknown): RecipeIngredient[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return { name: item };
      if (item && typeof item === "object" && "name" in item) {
        const row = item as { name?: unknown; quantity?: unknown };
        return {
          name: String(row.name ?? "").trim(),
          quantity: typeof row.quantity === "string" ? row.quantity : undefined,
        };
      }
      return null;
    })
    .filter((item): item is RecipeIngredient => Boolean(item?.name));
}

function recipeSteps(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object" && "instruction" in item) {
        return String((item as { instruction?: unknown }).instruction ?? "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function compressImage(dataUrl: string, max = 1024): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      if (scale === 1 && dataUrl.length <= 1_500_000) return resolve(dataUrl);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) return resolve(dataUrl);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      } catch {
        resolve(dataUrl);
      }
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}

function ProgressHeader({
  step,
  onBack,
  busy,
}: {
  step: number;
  onBack?: () => void;
  busy: boolean;
}) {
  return (
    <header className="meal-onboard-header">
      <div className="meal-onboard-brand-row">
        <div className="flex items-center gap-2.5">
          {onBack ? (
            <button
              type="button"
              className="meal-onboard-back"
              onClick={onBack}
              disabled={busy}
              aria-label="Go back"
            >
              <ArrowLeft size={17} />
            </button>
          ) : (
            <img src="/mascots/mascot-classic.png" alt="" className="meal-onboard-logo" />
          )}
          <span className="meal-onboard-brand">MealMate</span>
        </div>
        <span className="meal-onboard-step">
          Step {step + 1} of {TOTAL_STEPS}
        </span>
      </div>
      <div
        className="meal-onboard-progress"
        role="progressbar"
        aria-label="Onboarding progress"
        aria-valuemin={1}
        aria-valuemax={TOTAL_STEPS}
        aria-valuenow={step + 1}
      >
        {Array.from({ length: TOTAL_STEPS }).map((_, index) => (
          <span key={index} data-active={index <= step} />
        ))}
      </div>
    </header>
  );
}

function SelectedBadge() {
  return (
    <span className="meal-onboard-check" aria-hidden="true">
      <Check size={13} strokeWidth={3} />
    </span>
  );
}

function RecipeDetails({
  recipe,
  saved,
  saving,
  kicker,
  onSave,
}: {
  recipe: RecipeRecord;
  saved: boolean;
  saving: boolean;
  kicker: string;
  onSave: () => void;
}) {
  const ingredients = recipeIngredients(recipe.ingredients);
  const steps = recipeSteps(recipe.steps);
  const prep = typeof recipe.prep_time_minutes === "number" ? recipe.prep_time_minutes : null;
  const cook = typeof recipe.cook_time_minutes === "number" ? recipe.cook_time_minutes : null;
  const total = recipe.cooking_time_minutes ?? (prep || cook ? (prep ?? 0) + (cook ?? 0) : null);
  const servings = recipe.servings ?? 2;

  return (
    <div className="meal-onboard-recipe">
      <div className="meal-onboard-recipe-photo">
        <RecipeImage
          recipe={recipe}
          size="hero"
          priority
          generating={!recipe.image_url}
          className="h-full w-full"
        />
        <div className="meal-onboard-recipe-photo-overlay" />
        <span className="meal-onboard-recipe-kicker">{kicker}</span>
      </div>
      <div className="meal-onboard-recipe-body">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2>{recipe.name}</h2>
            {recipe.description ? (
              <p className="meal-onboard-recipe-desc">{recipe.description}</p>
            ) : null}
          </div>
          <button
            type="button"
            className={`meal-onboard-save ${saved ? "is-saved" : ""}`}
            onClick={onSave}
            disabled={saving || saved}
            aria-label={saved ? "Recipe saved" : "Save recipe"}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Heart size={16} />}
            <span>{saved ? "Saved" : "Save"}</span>
          </button>
        </div>

        <div className="meal-onboard-recipe-meta">
          {total ? (
            <span>
              <Clock size={14} /> {total} min
            </span>
          ) : null}
          <span>
            <Users size={14} /> {servings} servings
          </span>
          {recipe.calories ? (
            <span>
              <Flame size={14} /> {recipe.calories} kcal
            </span>
          ) : null}
        </div>

        <div className="meal-onboard-recipe-grid">
          <section>
            <h3>Ingredients</h3>
            <ul>
              {ingredients.map((ingredient) => (
                <li key={`${ingredient.name}-${ingredient.quantity ?? ""}`}>
                  <span>{ingredient.name}</span>
                  {ingredient.quantity ? <strong>{ingredient.quantity}</strong> : null}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>Method</h3>
            <ol>
              {steps.map((step, index) => (
                <li key={`${index}-${step.slice(0, 24)}`}>
                  <span>{index + 1}</span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {(recipe.protein_g || recipe.carbs_g || recipe.fat_g) && (
          <div className="meal-onboard-nutrition">
            {recipe.protein_g ? <span>Protein {recipe.protein_g}g</span> : null}
            {recipe.carbs_g ? <span>Carbs {recipe.carbs_g}g</span> : null}
            {recipe.fat_g ? <span>Fat {recipe.fat_g}g</span> : null}
          </div>
        )}

        <div className="meal-onboard-mia-note">
          <ChefMascot animate className="h-12 w-12" />
          <p>See? You&apos;ve already got something delicious.</p>
        </div>
      </div>
    </div>
  );
}

export function OnboardingExperience({
  userId,
  userDisplayName = "",
  onCompleted,
}: {
  userId: string;
  userDisplayName?: string;
  onCompleted?: () => void | Promise<void>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const { i18n } = useTranslation();
  const activeLanguage = normalizeAppLanguage(i18n.resolvedLanguage ?? i18n.language);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [preferences, setPreferences] = useState<FoodPreferences>(EMPTY_PREFERENCES);
  const [problems, setProblems] = useState<string[]>([]);
  const [weeklyGoal, setWeeklyGoal] = useState<number | null>(5);
  const [ingredients, setIngredients] = useState<string[]>([]);
  const [manualIngredient, setManualIngredient] = useState("");
  const [recipe, setRecipe] = useState<RecipeRecord | null>(null);
  const [recipeFromCatalog, setRecipeFromCatalog] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [savingStep, setSavingStep] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [savedRecipe, setSavedRecipe] = useState(false);
  const [savingRecipe, setSavingRecipe] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        let remote: FoodPreferences | null = null;
        let fetchFailed = false;
        try {
          remote = await withTimeout(
            getMyPreferences(),
            12_000,
            "Loading your saved setup took too long.",
          );
        } catch {
          fetchFailed = true;
        }

        if (!active) return;
        if (fetchFailed) {
          const cached = readFlowProgressCache(userId, { ignoreTtl: true });
          const local = readLocalPreferences(userId);
          if (cached?.onboardingCompleted || local?.onboarding_completed) {
            if (onCompleted) await onCompleted();
            else
              await navigate({
                href: await resolvePostAuthDestination(userId, user?.email),
                replace: true,
              });
            return;
          }
          if (isRecentlyCreatedAccount()) {
            setPreferences({
              ...EMPTY_PREFERENCES,
              preferred_name: userDisplayName || null,
            });
            return;
          }
          setLoadError("We couldn't load your setup. Check your connection and try again.");
          return;
        }

        if (remote?.onboarding_completed) {
          writeLocalPreferences(remote, userId);
          clearOnboardingDraft(userId);
          writeFlowProgressCache(userId, {
            onboardingCompleted: true,
            onboardingStatus: "completed",
            tourCompleted: hasSeenTour(userId),
          });
          if (onCompleted) await onCompleted();
          else
            await navigate({
              href: await resolvePostAuthDestination(userId, user?.email),
              replace: true,
            });
          return;
        }

        const draft = readOnboardingDraft(userId);
        const base: FoodPreferences = {
          ...EMPTY_PREFERENCES,
          ...(remote ?? {}),
          ...(draft?.preferences ?? {}),
          preferred_name:
            remote?.preferred_name ?? draft?.preferences.preferred_name ?? userDisplayName ?? null,
        };
        setPreferences(base);
        const restoredProblems = base.onboarding_problems?.length
          ? base.onboarding_problems
          : problemLabelsFromPreferences(base);
        setProblems(restoredProblems);
        setWeeklyGoal(base.weekly_cooking_goal ?? 5);
        setIngredients(readIngredients(base.onboarding_ingredients));
        const restoredStep =
          typeof draft?.step === "number"
            ? draft.step
            : typeof base.onboarding_step === "number"
              ? base.onboarding_step
              : 0;
        setStep(Math.min(Math.max(0, restoredStep), TOTAL_STEPS - 1));

        if (base.onboarding_recipe_slug) {
          try {
            const stored = await withTimeout(
              getRecipeCatalogEntry({ data: { slug: base.onboarding_recipe_slug } }),
              12_000,
              "Loading your recipe took too long.",
            ).catch(() => null);
            if (active && stored) setRecipe(stored as RecipeRecord);
          } catch {
            // A missing generated image/recipe must not block onboarding.
          }
        }
      } catch {
        if (active) {
          setLoadError("We couldn't load your setup. Check your connection and try again.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [navigate, onCompleted, user?.email, userDisplayName, userId]);

  useEffect(() => {
    if (loading || loadError) return;
    saveOnboardingDraft(
      userId,
      step,
      {
        ...preferences,
        onboarding_problems: problems,
        onboarding_ingredients: ingredients,
        onboarding_recipe_slug: recipe?.slug ?? null,
        weekly_cooking_goal: weeklyGoal,
        onboarding_step: step,
      },
      {
        maxPageReached: step + 1,
        completedPages: Array.from({ length: step + 1 }, (_, index) => index + 1),
      },
    );
  }, [
    ingredients,
    loadError,
    loading,
    preferences,
    problems,
    recipe?.slug,
    step,
    userId,
    weeklyGoal,
  ]);

  function buildPreferences(completed: boolean, nextStep = step): FoodPreferences {
    const withProblems = prefsForProblems(problems, preferences);
    const now = new Date().toISOString();
    return {
      ...withProblems,
      weekly_cooking_goal: weeklyGoal ?? 5,
      onboarding_problems: problems,
      onboarding_ingredients: ingredients,
      onboarding_recipe_slug: recipe?.slug ?? null,
      onboarding_step: nextStep,
      onboarding_completed: completed,
      onboarding_status: completed ? "completed" : "in_progress",
      updated_at: now,
      ...(completed
        ? {
            onboarding_completed_at: withProblems.onboarding_completed_at ?? now,
            onboarding_restarted_at: null,
            personalisation_profile: buildPersonalisationProfile(withProblems),
          }
        : {}),
    };
  }

  async function persist(nextStep: number, completed: boolean): Promise<FoodPreferences | null> {
    if (savingStep) return null;
    setSavingStep(true);
    setStepError(null);
    const payload = buildPreferences(completed, nextStep);
    const platform = detectClientPlatform();
    const country = detectClientCountry();
    try {
      await withTimeout(
        saveMyPreferences({ data: { ...payload, platform, country } }),
        12_000,
        "Saving your progress is taking too long.",
      );
    } catch (serverError) {
      const savedDirect = await withTimeout(
        writeClientProfilePreferences(userId, payload, { platform, country }).catch(() => false),
        8_000,
        "Fallback save timed out.",
      ).catch(() => false);
      if (!savedDirect) {
        if (!isRecentlyCreatedAccount()) {
          console.error("[Onboarding] Failed to save progress:", serverError);
          setStepError(
            "We couldn't save that yet. Check your connection and try again — your choices are still here.",
          );
          toast.error("Could not save your progress");
          setSavingStep(false);
          return null;
        }
        writeLocalPreferences(payload, userId);
        toast.message(
          "Saved on this device. Mia will sync your setup when the connection returns.",
        );
      }
    }
    setPreferences(payload);
    if (!completed) {
      saveOnboardingDraft(userId, nextStep, payload, {
        maxPageReached: Math.max(nextStep + 1, step + 1),
        completedPages: Array.from({ length: nextStep + 1 }, (_, index) => index + 1),
      });
    }
    setSavingStep(false);
    return payload;
  }

  async function next() {
    if (step === 0 && problems.length === 0) {
      setStepError("Choose at least one struggle so Mia can help with the right things.");
      return;
    }
    if (step === 1 && !weeklyGoal) {
      setStepError("Choose how many home-cooked meals you want to make each week.");
      return;
    }
    const nextStep = Math.min(step + 1, TOTAL_STEPS - 1);
    const saved = await persist(nextStep, false);
    if (saved) {
      setStep(nextStep);
      setStepError(null);
    }
  }

  function back() {
    if (savingStep || finishing) return;
    setStepError(null);
    setStep((current) => Math.max(0, current - 1));
  }

  function toggleProblem(label: string) {
    setStepError(null);
    setProblems((current) =>
      current.includes(label) ? current.filter((item) => item !== label) : [...current, label],
    );
  }

  function addIngredient(raw: string) {
    const name = raw.trim().toLowerCase();
    if (!name) return;
    setStepError(null);
    setIngredients((current) => {
      if (current.includes(name)) return current;
      if (current.length >= MAX_INGREDIENTS) {
        toast.message(`You can add up to ${MAX_INGREDIENTS} ingredients.`);
        return current;
      }
      return [...current, name];
    });
  }

  function removeIngredient(name: string) {
    setIngredients((current) => current.filter((item) => item !== name));
    setRecipe(null);
    setSavedRecipe(false);
  }

  async function scanPhoto(file: File) {
    if (!file.type.startsWith("image/")) {
      setScanError("That file isn't a photo. Choose an image from your camera or gallery.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setScanError("That photo is too large. Choose a photo under 25 MB.");
      return;
    }
    setScanning(true);
    setScanError(null);
    setPreview(null);
    try {
      const dataUrl = await compressImage(await fileToDataUrl(file));
      setPreview(dataUrl);
      const found = await withTimeout(
        scanOnboardingIngredients({ data: { imageDataUrl: dataUrl } }),
        30_000,
        "Mia's scan took too long. Add ingredients manually below.",
      );
      if (Array.isArray(found) && found.length > 0) {
        const names = found
          .map((item) =>
            String(item.name ?? "")
              .trim()
              .toLowerCase(),
          )
          .filter(Boolean);
        setIngredients((current) =>
          Array.from(new Set([...current, ...names])).slice(0, MAX_INGREDIENTS),
        );
        toast.success(`Mia spotted ${names.length} ingredient${names.length === 1 ? "" : "s"}.`);
      } else {
        setScanError("Mia couldn't spot ingredients in that photo. Add them manually below.");
      }
    } catch (error) {
      setScanError(
        toUserFacingError(error, "Mia couldn't scan that photo. Add ingredients manually below."),
      );
    } finally {
      setScanning(false);
    }
  }

  function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void scanPhoto(file);
    event.target.value = "";
  }

  async function findCatalogRecipe(): Promise<RecipeRecord | null> {
    for (const ingredient of ingredients.slice(0, 3)) {
      const matches = await withTimeout(
        queryClient.fetchQuery(recipesByCategoryQuery(undefined, ingredient)),
        12_000,
        "Recipe search took too long.",
      ).catch(() => []);
      const match = matches[0];
      if (!match) continue;
      const detail = await withTimeout(
        getRecipeCatalogEntry({ data: { slug: match.slug } }),
        12_000,
        "Loading the recipe took too long.",
      ).catch(() => null);
      if (detail) return detail as RecipeRecord;
    }
    return null;
  }

  async function findRecipe() {
    if (ingredients.length < RECIPE_TARGET) {
      setStepError(`Add at least ${RECIPE_TARGET} ingredients so Mia has something to work with.`);
      return;
    }
    setGenerating(true);
    setGenerationError(null);
    setRecipe(null);
    setRecipeFromCatalog(false);
    setSavedRecipe(false);
    try {
      const goalText = weeklyGoal ? ` for ${weeklyGoal} home-cooked meals a week` : "";
      const query =
        `Create a delicious home recipe using ${ingredients.slice(0, 8).join(", ")}${goalText}`.slice(
          0,
          200,
        );
      const generated = await withTimeout(
        generateRecipe({ data: { query } }),
        60_000,
        "Mia took too long to finish that recipe. Please try again.",
      ).catch(() => null);
      let detail: RecipeRecord | null = generated?.slug
        ? ((await withTimeout(
            getRecipeCatalogEntry({ data: { slug: generated.slug } }),
            20_000,
            "Loading your recipe took too long.",
          ).catch(() => null)) as RecipeRecord | null)
        : null;
      const usedCatalogFallback = !detail;
      if (!detail) detail = await findCatalogRecipe();
      if (!detail) {
        throw new Error("Mia couldn't finish that recipe. Please try again.");
      }
      setRecipe(detail as RecipeRecord);
      setRecipeFromCatalog(usedCatalogFallback);
      setPreferences((current) => ({
        ...current,
        onboarding_recipe_slug: detail.slug,
        onboarding_ingredients: ingredients,
      }));
      void dispatchAnalyticsEvent({
        userId,
        eventName: "mia_interaction",
        entityId: detail.slug,
        metadata: {
          action: usedCatalogFallback
            ? "onboarding_recipe_catalog_fallback"
            : "onboarding_recipe_generated",
          ingredients: ingredients.join(","),
        },
      });
      toast.success(
        usedCatalogFallback
          ? "Here's a recipe from our kitchen while Mia rests."
          : "Mia made you something delicious.",
      );
    } catch (error) {
      setGenerationError(
        toUserFacingError(
          error,
          "Mia is unavailable right now. You can continue and browse recipes instead.",
        ),
      );
    } finally {
      setGenerating(false);
    }
  }

  async function saveRecipe() {
    if (!recipe || savedRecipe || savingRecipe) return;
    setSavingRecipe(true);
    try {
      const { error } = await firebaseData
        .from("favorites")
        .insert({ recipe_id: recipe.id, user_id: userId })
        .select();
      if (error) throw error;
      setSavedRecipe(true);
      void queryClient.invalidateQueries({ queryKey: ["favorites"] }).catch(() => undefined);
      toast.success("Recipe saved for later.");
    } catch {
      toast.error("Couldn't save that recipe", {
        description: "Your recipe is still here. Try saving again in a moment.",
      });
    } finally {
      setSavingRecipe(false);
    }
  }

  async function finish() {
    if (finishing || savingStep) return;
    setFinishing(true);
    setStepError(null);
    try {
      const saved = await persist(TOTAL_STEPS - 1, true);
      if (!saved) return;
      writeLocalPreferences(saved, userId);
      clearOnboardingDraft(userId);
      const tourDone = hasSeenTour(userId);
      writeFlowProgressCache(userId, {
        onboardingCompleted: true,
        onboardingStatus: "completed",
        tourCompleted: tourDone,
      });
      queryClient.setQueryData(
        ["user-flow-progress", userId],
        (previous: { tourCompleted?: boolean; freeModeEntered?: boolean } | null | undefined) => ({
          onboardingCompleted: true,
          onboardingStatus: "completed" as const,
          tourCompleted: Boolean(previous?.tourCompleted || tourDone),
          freeModeEntered: Boolean(previous?.freeModeEntered),
        }),
      );
      void dispatchAnalyticsEvent({
        userId,
        eventName: "onboarding_completed",
        pageNumber: TOTAL_STEPS,
        dedupeKey: "completed",
        metadata: {
          problems,
          weeklyCookingGoal: weeklyGoal,
          ingredients,
          recipeSlug: recipe?.slug ?? null,
        },
      }).catch(() => undefined);
      void import("@/lib/analytics-events.functions")
        .then(({ saveStructuredOnboardingState }) =>
          saveStructuredOnboardingState({
            data: {
              preferences: saved as unknown as Record<string, unknown>,
              currentPage: TOTAL_STEPS,
              maxPageReached: TOTAL_STEPS,
              completedPages: [1, 2, 3],
              status: "completed",
              startedAt: saved.onboarding_completed_at ?? new Date().toISOString(),
            },
          }),
        )
        .catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ["preferences"] }).catch(() => undefined);
      toast.success("Your kitchen is ready.");
      if (onCompleted) {
        await onCompleted();
      } else {
        await navigate({ href: "/premium?onboarding=1", replace: true });
      }
    } catch {
      setStepError("We couldn't finish your setup. Check your connection and try again.");
    } finally {
      setFinishing(false);
    }
  }

  if (loading) {
    return (
      <main className="meal-onboard" aria-busy="true">
        <div className="meal-onboard-loading">
          <ChefMascot animate className="h-24 w-24" />
          <p>Mia is setting the table…</p>
        </div>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="meal-onboard">
        <div className="meal-onboard-error" role="alert">
          <h1>Let&apos;s get you cooking.</h1>
          <p>{loadError}</p>
          <Button type="button" onClick={() => window.location.reload()} className="mt-4">
            Try again
          </Button>
        </div>
      </main>
    );
  }

  const selectedProblemIds = problems
    .map(problemIdFromLabel)
    .filter((id): id is ProblemId => Boolean(id));
  const canContinue = step === 0 ? problems.length > 0 : step === 1 ? Boolean(weeklyGoal) : false;

  return (
    <main className="meal-onboard">
      <div className="meal-onboard-shell">
        <ProgressHeader
          step={step}
          onBack={step > 0 ? back : undefined}
          busy={savingStep || finishing}
        />

        <div className="meal-onboard-scroll">
          {step === 0 && (
            <section className="meal-onboard-section">
              <div className="meal-onboard-hero">
                <div className="meal-onboard-mia-wrap">
                  <ChefMascot animate mood="happy" className="h-20 w-20" />
                </div>
                <p className="meal-onboard-eyebrow">Your reasons. Your journey.</p>
                <h1>What&apos;s your biggest struggle with food?</h1>
                <p className="meal-onboard-subtitle">Let&apos;s make cooking easier for you.</p>
              </div>

              <div className="meal-onboard-problem-grid">
                {PROBLEMS.map((problem) => {
                  const Icon = problem.icon;
                  const selected = selectedProblemIds.includes(problem.id);
                  return (
                    <button
                      type="button"
                      key={problem.id}
                      className={`meal-onboard-problem-card ${selected ? "is-selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => toggleProblem(problem.label)}
                    >
                      <span className="meal-onboard-problem-icon">
                        <Icon size={20} />
                      </span>
                      <span className="meal-onboard-problem-copy">
                        <strong>{problem.label}</strong>
                        <small>{problem.description}</small>
                      </span>
                      {selected ? <SelectedBadge /> : null}
                    </button>
                  );
                })}
              </div>
              <p className="meal-onboard-hint">Select everything that sounds like you.</p>
            </section>
          )}

          {step === 1 && (
            <section className="meal-onboard-section">
              <div className="meal-onboard-hero">
                <p className="meal-onboard-eyebrow">Make it yours.</p>
                <h1>How many home-cooked meals a week?</h1>
                <p className="meal-onboard-subtitle">
                  Pick a goal that feels realistic, not punishing. You can change it anytime.
                </p>
              </div>

              <div
                className="meal-onboard-goal-list"
                role="radiogroup"
                aria-label="Weekly home-cooked meal goal"
              >
                {[3, 5, 7].map((value) => {
                  const selected = weeklyGoal === value;
                  return (
                    <button
                      type="button"
                      key={value}
                      role="radio"
                      aria-checked={selected}
                      className={`meal-onboard-goal ${selected ? "is-selected" : ""}`}
                      onClick={() => {
                        setWeeklyGoal(value);
                        setStepError(null);
                      }}
                    >
                      <span className="meal-onboard-goal-number">{value}</span>
                      <span className="meal-onboard-goal-copy">
                        <strong>{value} meals</strong>
                        <small>
                          {value === 3
                            ? "A gentle start"
                            : value === 5
                              ? "A steady rhythm"
                              : "A full kitchen week"}
                        </small>
                      </span>
                      {value === 5 ? (
                        <span className="meal-onboard-goal-badge">Most popular</span>
                      ) : null}
                      {selected ? <SelectedBadge /> : null}
                    </button>
                  );
                })}
              </div>

              <div className="meal-onboard-commitment" aria-live="polite">
                <span className="meal-onboard-commitment-icon">
                  <ChefHat size={20} />
                </span>
                <div>
                  <p>
                    You&apos;re committing to making <strong>{weeklyGoal ?? "—"} meals</strong> at
                    home every week.
                  </p>
                  <small>
                    Cooking at home is one of the simplest ways to save money, eat better and waste
                    less food. Mia will shape your planner around this goal.
                  </small>
                </div>
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="meal-onboard-section">
              <div className="meal-onboard-hero">
                <p className="meal-onboard-eyebrow">No subscription needed yet.</p>
                <h1>Let&apos;s make something delicious.</h1>
                <p className="meal-onboard-subtitle">
                  Scan what&apos;s in your kitchen and let Mia do the rest.
                </p>
              </div>

              <div className="meal-onboard-scan-card">
                <div className="meal-onboard-scan-head">
                  <span className="meal-onboard-scan-icon">
                    <Camera size={20} />
                  </span>
                  <div>
                    <strong>Scan your kitchen</strong>
                    <small>Point your camera at your ingredients, or choose a photo.</small>
                  </div>
                </div>
                {preview ? (
                  <div className="meal-onboard-preview">
                    <img src={preview} alt="Kitchen scan preview" />
                  </div>
                ) : null}
                <div className="meal-onboard-scan-actions">
                  <button
                    type="button"
                    className="meal-onboard-scan-button"
                    disabled={scanning}
                    onClick={() => cameraRef.current?.click()}
                  >
                    {scanning ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Camera size={16} />
                    )}
                    {scanning ? "Mia is looking…" : "Open camera"}
                  </button>
                  <button
                    type="button"
                    className="meal-onboard-scan-link"
                    disabled={scanning}
                    onClick={() => galleryRef.current?.click()}
                  >
                    <ImagePlus size={16} /> Choose photo
                  </button>
                </div>
                {scanError ? (
                  <p className="meal-onboard-inline-error" role="status">
                    {scanError}
                  </p>
                ) : null}
                <p className="meal-onboard-scan-note">
                  Camera blocked or unavailable? Add ingredients manually below — every path works.
                </p>
              </div>

              <div className="meal-onboard-kitchen">
                <div className="meal-onboard-kitchen-head">
                  <div>
                    <p className="meal-onboard-eyebrow">Your virtual kitchen</p>
                    <h2>
                      {ingredients.length} ingredient{ingredients.length === 1 ? "" : "s"} ready
                    </h2>
                  </div>
                  <span className="meal-onboard-kitchen-count">
                    {Math.min(ingredients.length, RECIPE_TARGET)}/{RECIPE_TARGET}
                  </span>
                </div>
                {ingredients.length === 0 ? (
                  <p className="meal-onboard-empty-kitchen">
                    Add three ingredients and Mia will turn them into a real recipe.
                  </p>
                ) : (
                  <div className="meal-onboard-ingredient-grid">
                    {ingredients.map((ingredient) => (
                      <span className="meal-onboard-ingredient" key={ingredient}>
                        <span className="meal-onboard-ingredient-dot" aria-hidden="true" />
                        {ingredient}
                        <button
                          type="button"
                          onClick={() => removeIngredient(ingredient)}
                          aria-label={`Remove ${ingredient}`}
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <form
                  className="meal-onboard-add-ingredient"
                  onSubmit={(event) => {
                    event.preventDefault();
                    addIngredient(manualIngredient);
                    setManualIngredient("");
                  }}
                >
                  <Input
                    value={manualIngredient}
                    onChange={(event) => setManualIngredient(event.target.value)}
                    placeholder="Add an ingredient…"
                    aria-label="Add an ingredient"
                    maxLength={60}
                  />
                  <button type="submit" aria-label="Add ingredient">
                    <Plus size={18} />
                  </button>
                </form>

                <div className="meal-onboard-suggestions">
                  {INGREDIENT_SUGGESTIONS.filter((item) => !ingredients.includes(item))
                    .slice(0, 8)
                    .map((item) => (
                      <button type="button" key={item} onClick={() => addIngredient(item)}>
                        + {item}
                      </button>
                    ))}
                </div>
              </div>

              {generating ? (
                <div className="meal-onboard-generating" role="status" aria-live="polite">
                  <div className="meal-onboard-generating-mia">
                    <ChefMascot animate mood="thinking" className="h-24 w-24" />
                  </div>
                  <div>
                    <strong>Mia is writing your recipe…</strong>
                    <p>
                      Balancing your ingredients into something you&apos;ll actually want to cook.
                    </p>
                  </div>
                </div>
              ) : null}

              {generationError ? (
                <div className="meal-onboard-generation-error" role="alert">
                  <p>{generationError}</p>
                  <button type="button" onClick={() => void findRecipe()}>
                    <RotateCcw size={15} /> Try Mia again
                  </button>
                </div>
              ) : null}

              {recipe ? (
                <RecipeDetails
                  recipe={recipe}
                  saved={savedRecipe}
                  saving={savingRecipe}
                  kicker={
                    recipeFromCatalog ? "A MealMate kitchen favourite" : "Mia made this for you"
                  }
                  onSave={() => void saveRecipe()}
                />
              ) : null}
            </section>
          )}
        </div>

        <footer className="meal-onboard-footer">
          {stepError ? (
            <p className="meal-onboard-step-error" role="alert">
              {stepError}
            </p>
          ) : null}
          {step < 2 ? (
            <button
              type="button"
              className="meal-onboard-primary"
              disabled={!canContinue || savingStep || finishing}
              onClick={() => void next()}
            >
              {savingStep ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={17} />}
              <span>{savingStep ? "Saving…" : "Continue"}</span>
              {!savingStep ? <ArrowRight size={17} /> : null}
            </button>
          ) : recipe ? (
            <button
              type="button"
              className="meal-onboard-primary"
              disabled={finishing || savingStep}
              onClick={() => void finish()}
            >
              {finishing ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={17} />}
              <span>{finishing ? "Preparing your kitchen…" : "Continue to MealMate Pro"}</span>
              {!finishing ? <ArrowRight size={17} /> : null}
            </button>
          ) : (
            <button
              type="button"
              className="meal-onboard-primary"
              disabled={ingredients.length < RECIPE_TARGET || generating}
              onClick={() => void findRecipe()}
            >
              {generating ? <Loader2 size={18} className="animate-spin" /> : <ChefHat size={18} />}
              <span>{generating ? "Mia is cooking…" : "Find my recipe"}</span>
              {!generating ? <ArrowRight size={17} /> : null}
            </button>
          )}
          <div className="meal-onboard-footer-meta">
            <label className="meal-onboard-lang">
              <Globe size={13} aria-hidden="true" />
              <span className="sr-only">Language</span>
              <select
                aria-label="Language"
                value={activeLanguage}
                onChange={(event) => {
                  void i18n.changeLanguage(event.target.value);
                }}
              >
                {APP_LANGUAGES.map((language) => (
                  <option key={language.code} value={language.code}>
                    {language.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="meal-onboard-privacy">Your answers stay in your MealMate account.</p>
          </div>
        </footer>

        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={handlePhoto}
        />
        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={handlePhoto}
        />
      </div>
    </main>
  );
}
