import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import { EMPTY_PREFERENCES } from "@/lib/preferences";
import { readOnboardingDraft, saveOnboardingDraft } from "@/lib/onboarding-progress";
import { Route } from "@/routes/onboarding";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
  navigate: vi.fn(),
  generateRecipe: vi.fn(),
  getRecipe: vi.fn(),
  scan: vi.fn(),
  destination: vi.fn(),
  insertFavorite: vi.fn(),
  catalog: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => mocks.navigate,
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({
    user: { id: "account-a", email: "chef@example.com", displayName: "Chef Thabo" },
    loading: false,
  }),
}));

vi.mock("@/lib/preferences.functions", () => ({
  getMyPreferences: mocks.get,
  saveMyPreferences: mocks.save,
}));

vi.mock("@/lib/client-profile-prefs", () => ({
  writeClientProfilePreferences: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/ai.functions", () => ({
  generateRecipe: mocks.generateRecipe,
  scanOnboardingIngredients: mocks.scan,
}));

vi.mock("@/lib/recipe-catalog.functions", () => ({
  getRecipeCatalogEntry: mocks.getRecipe,
}));

vi.mock("@/lib/queries", () => ({
  recipesByCategoryQuery: (category: string | undefined, search: string) => ({
    queryKey: ["test-catalog", category ?? "all", search],
    queryFn: () => mocks.catalog(category, search),
  }),
}));

vi.mock("@/lib/analytics-events", () => ({
  detectClientPlatform: () => "web",
  detectClientCountry: () => "ZA",
  dispatchAnalyticsEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/analytics-events.functions", () => ({
  saveStructuredOnboardingState: vi.fn().mockResolvedValue({ ok: true }),
  trackUserAnalyticsEvent: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/auth-destination", () => ({
  resolvePostAuthDestination: mocks.destination,
}));

vi.mock("@/lib/firebase-data", () => ({
  firebaseData: {
    from: () => ({
      insert: () => ({
        select: mocks.insertFavorite,
      }),
    }),
  },
}));

vi.mock("@/components/chef-mascot", () => ({
  ChefMascot: () => <div aria-hidden="true">Mia</div>,
}));
vi.mock("@/components/recipe-image", () => ({
  RecipeImage: () => <div>Food photograph</div>,
}));

const Page = Route.options.component as ComponentType;

function renderWithQuery(ui: React.ReactElement) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );
}

const generatedRecipe = {
  id: "recipe-1",
  slug: "mia-chicken-rice",
  name: "Mia's Chicken Rice Bowl",
  description: "A quick, comforting bowl built from your kitchen.",
  image_url: null,
  cooking_time_minutes: 25,
  servings: 2,
  calories: 480,
  protein_g: 32,
  carbs_g: 48,
  fat_g: 14,
  ingredients: [
    { name: "chicken", quantity: "2 breasts" },
    { name: "rice", quantity: "1 cup" },
    { name: "tomatoes", quantity: "2" },
  ],
  steps: ["Cook the rice.", "Season and pan-fry the chicken.", "Fold in tomatoes and serve."],
};

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.get.mockResolvedValue(null);
  mocks.save.mockResolvedValue({ ok: true });
  mocks.navigate.mockResolvedValue(undefined);
  mocks.generateRecipe.mockResolvedValue({
    slug: "mia-chicken-rice",
    id: "recipe-1",
    cached: false,
  });
  mocks.getRecipe.mockResolvedValue(generatedRecipe);
  mocks.catalog.mockResolvedValue([]);
  mocks.scan.mockResolvedValue([]);
  mocks.destination.mockResolvedValue("/premium?onboarding=1");
  mocks.insertFavorite.mockResolvedValue({ error: null, data: [{ id: "fav-1" }] });
});

afterEach(() => cleanup());

describe("three-step onboarding experience", () => {
  it("understands the problem, commits to a weekly goal, generates a real recipe, then shows Pro", async () => {
    renderWithQuery(<Page />);

    await screen.findByRole("heading", { name: "What's your biggest struggle with food?" });
    fireEvent.click(screen.getByRole("button", { name: /Don't know what to cook/i }));
    fireEvent.click(screen.getByRole("button", { name: /Save money/i }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await screen.findByRole("heading", { name: "How many home-cooked meals a week?" });
    fireEvent.click(screen.getByRole("radio", { name: /7 meals/i }));
    expect(screen.getByText(/committing to making/i)).toHaveTextContent("7 meals");
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await screen.findByRole("heading", { name: "Let's make something delicious." });
    fireEvent.click(screen.getByRole("button", { name: "+ chicken" }));
    fireEvent.click(screen.getByRole("button", { name: "+ rice" }));
    fireEvent.click(screen.getByRole("button", { name: "+ tomatoes" }));
    fireEvent.click(screen.getByRole("button", { name: /Find my recipe/i }));

    await screen.findByRole("heading", { name: "Mia's Chicken Rice Bowl" });
    expect(mocks.generateRecipe).toHaveBeenCalledWith({
      data: { query: expect.stringContaining("chicken, rice, tomatoes") },
    });
    expect(screen.getByText("Mia made this for you")).toBeInTheDocument();
    expect(screen.getByText("Cook the rice.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Save recipe/i }));
    await waitFor(() => expect(mocks.insertFavorite).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /Continue to MealMate Pro/i }));

    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          onboarding_completed: true,
          onboarding_status: "completed",
          onboarding_problems: ["Don't know what to cook", "Save money"],
          goals: expect.arrayContaining(["Discover new recipes.", "Save money on food."]),
          challenges: ["I never know what to cook."],
          weekly_cooking_goal: 7,
          onboarding_ingredients: ["chicken", "rice", "tomatoes"],
          onboarding_recipe_slug: "mia-chicken-rice",
        }),
      }),
    );
    expect(readOnboardingDraft("account-a")).toBeNull();
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({
        href: "/premium?onboarding=1",
        replace: true,
      }),
    );
  });

  it("keeps the manual ingredient path working when camera scanning is unavailable", async () => {
    mocks.scan.mockRejectedValue(new Error("Camera unavailable"));
    renderWithQuery(<Page />);

    await screen.findByRole("heading", { name: "What's your biggest struggle with food?" });
    fireEvent.click(screen.getByRole("button", { name: /Eat healthier/i }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "How many home-cooked meals a week?" });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Let's make something delicious." });

    const input = screen.getByLabelText("Add an ingredient");
    for (const ingredient of ["spinach", "eggs", "onion"]) {
      fireEvent.change(input, { target: { value: ingredient } });
      fireEvent.submit(input.closest("form") as HTMLFormElement);
    }
    expect(screen.getByText(/3 ingredients ready/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Find my recipe/i })).toBeEnabled();
    expect(screen.getByText(/Camera blocked or unavailable/i)).toBeInTheDocument();
  });

  it("adds visible ingredients from a kitchen photo", async () => {
    mocks.scan.mockResolvedValue([{ name: "Chicken" }, { name: "Rice" }, { name: "Tomatoes" }]);
    class MockFileReader {
      result = "data:image/jpeg;base64,ZmFrZQ==";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        queueMicrotask(() => this.onload?.());
      }
    }
    class MockImage {
      width = 800;
      height = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("FileReader", MockFileReader);
    vi.stubGlobal("Image", MockImage);
    const { container } = renderWithQuery(<Page />);

    await screen.findByRole("heading", { name: "What's your biggest struggle with food?" });
    fireEvent.click(screen.getByRole("button", { name: /Eat healthier/i }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "How many home-cooked meals a week?" });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Let's make something delicious." });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(["fake"], "kitchen.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => expect(screen.getByText(/3 ingredients ready/)).toBeInTheDocument());
    expect(screen.getByText("chicken")).toBeInTheDocument();
    expect(screen.getByText("rice")).toBeInTheDocument();
    expect(screen.getByText("tomatoes")).toBeInTheDocument();
    expect(mocks.scan).toHaveBeenCalledWith({
      data: { imageDataUrl: "data:image/jpeg;base64,ZmFrZQ==" },
    });
    vi.unstubAllGlobals();
  });

  it("shows a retryable error when Mia cannot generate a recipe", async () => {
    mocks.generateRecipe.mockRejectedValueOnce(new Error("Mia is temporarily unavailable."));
    renderWithQuery(<Page />);

    await screen.findByRole("heading", { name: "What's your biggest struggle with food?" });
    fireEvent.click(screen.getByRole("button", { name: /Waste less food/i }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "How many home-cooked meals a week?" });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Let's make something delicious." });
    for (const name of ["+ chicken", "+ rice", "+ tomatoes"]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    fireEvent.click(screen.getByRole("button", { name: /Find my recipe/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't finish|temporarily unavailable/i,
    );
    expect(screen.getByRole("button", { name: /Try Mia again/i })).toBeInTheDocument();
  });

  it("falls back to a catalog recipe when Mia is unavailable", async () => {
    mocks.generateRecipe.mockRejectedValueOnce(new Error("Mia is temporarily unavailable."));
    mocks.catalog.mockResolvedValue([{ slug: "catalog-chicken-rice" }]);
    mocks.getRecipe.mockResolvedValue({
      ...generatedRecipe,
      slug: "catalog-chicken-rice",
      name: "Catalog Chicken Rice",
    });
    renderWithQuery(<Page />);

    await screen.findByRole("heading", { name: "What's your biggest struggle with food?" });
    fireEvent.click(screen.getByRole("button", { name: /Waste less food/i }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "How many home-cooked meals a week?" });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Let's make something delicious." });
    for (const name of ["+ chicken", "+ rice", "+ tomatoes"]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    fireEvent.click(screen.getByRole("button", { name: /Find my recipe/i }));

    await screen.findByRole("heading", { name: "Catalog Chicken Rice" });
    expect(screen.getByText("A MealMate kitchen favourite")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("resumes a saved step and selections", async () => {
    saveOnboardingDraft("account-a", 1, {
      ...EMPTY_PREFERENCES,
      onboarding_problems: ["Eat healthier"],
      weekly_cooking_goal: 5,
      onboarding_ingredients: ["eggs", "spinach", "tomatoes"],
      onboarding_step: 1,
    });
    renderWithQuery(<Page />);
    await screen.findByRole("heading", { name: "How many home-cooked meals a week?" });
    expect(screen.getByRole("radio", { name: /5 meals/i })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Let's make something delicious." });
    expect(screen.getByText(/3 ingredients ready/)).toBeInTheDocument();
  });

  it("sends completed accounts to their saved destination without replaying setup", async () => {
    mocks.get.mockResolvedValue({ ...EMPTY_PREFERENCES, onboarding_completed: true });
    mocks.destination.mockResolvedValue("/");
    renderWithQuery(<Page />);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({ href: "/", replace: true }));
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("does not allow continuing without choosing a struggle", async () => {
    renderWithQuery(<Page />);
    await screen.findByRole("heading", { name: "What's your biggest struggle with food?" });
    const continueButton = screen.getByRole("button", { name: /Continue/i });
    expect(continueButton).toBeDisabled();
  });
});
