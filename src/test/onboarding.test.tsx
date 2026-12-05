import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import i18n from "@/lib/i18n";
import { EMPTY_PREFERENCES } from "@/lib/preferences";
import { readOnboardingDraft, saveOnboardingDraft } from "@/lib/onboarding-progress";
import { Route } from "@/routes/onboarding";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => mocks.navigate,
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: { id: "account-a", displayName: "Chef Thabo" }, loading: false }),
}));

vi.mock("@/lib/preferences.functions", () => ({
  getMyPreferences: mocks.get,
  saveMyPreferences: mocks.save,
}));

vi.mock("@/lib/analytics-events.functions", () => ({
  saveStructuredOnboardingState: vi.fn().mockResolvedValue({ ok: true }),
  trackUserAnalyticsEvent: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/lib/billing.functions", () => ({
  verifyMyPremium: vi.fn().mockResolvedValue({ isPremium: false }),
  getIntroCompletion: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/components/mealmate-logo", () => ({ MealMateLogo: () => <span>MealMate</span> }));
vi.mock("@/components/recipe-image", () => ({ RecipeImage: () => <div>Food photograph</div> }));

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

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  await i18n.changeLanguage("en");
  mocks.get.mockResolvedValue(null);
  mocks.save.mockResolvedValue({ ok: true });
  mocks.navigate.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("onboarding account flow", () => {
  it("walks through all 8 onboarding steps, shows results summary, and continues to /premium", async () => {
    renderWithQuery(<Page />);

    // Step 1 (index 0): Welcome & Name & Food Goals
    await screen.findByRole("heading", { name: "Let's get you cooking." });
    fireEvent.click(screen.getByRole("button", { name: "Eat healthier." }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 2 (index 1): Challenges
    await screen.findByRole("heading", { name: "What are your food goals?" });
    fireEvent.click(screen.getByRole("button", { name: "I never know what to cook." }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 3 (index 2): Health & Fitness Focus
    await screen.findByRole("heading", { name: "How do you want to feel?" });
    fireEvent.click(screen.getByRole("button", { name: "Eat more balanced meals." }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 4 (index 3): Eating Habits & Cooking Frequency
    await screen.findByRole("heading", { name: "What does mealtime look like?" });
    fireEvent.click(screen.getByRole("button", { name: "A few times a week" }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 5 (index 4): Food Preferences, Allergies & Dietary Restrictions
    await screen.findByRole("heading", { name: "Dietary preferences & allergies" });
    fireEvent.click(screen.getByRole("button", { name: "South African food" }));
    fireEvent.click(screen.getByRole("button", { name: "Peanuts" }));
    fireEvent.click(screen.getByRole("button", { name: "Halal" }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 6 (index 5): Cooking Style & Time
    await screen.findByRole("heading", { name: "How confident are you in the kitchen?" });
    fireEvent.click(screen.getByText("Beginner"));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 7 (index 6): Discovery Attribution
    await screen.findByRole("heading", { name: "How did you discover MealMate?" });
    fireEvent.click(screen.getByRole("button", { name: "TikTok" }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 8 (index 7): Personalised Summary & Build Experience CTA
    const finish = await screen.findByRole("button", { name: /Build My MealMate Experience/i });
    fireEvent.click(finish);

    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          goal: "Eat healthier.",
          goals: ["Eat healthier."],
          challenges: ["I never know what to cook."],
          health_goals: ["Eat more balanced meals."],
          cooking_frequency: "A few times a week",
          dietary_restrictions: ["Halal"],
          allergies: ["Peanuts"],
          favorite_foods: ["South African food"],
          cooking_level: "Beginner",
          onboarding_completed: true,
          onboarding_status: "completed",
        }),
      }),
    );

    // Results screen appears before final journey CTA to /premium
    await screen.findByRole("heading", { name: "Your MealMate experience is ready." });
    expect(readOnboardingDraft("account-a")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Start my journey/i }));
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );
  });

  it("keeps failed completion retryable and prevents duplicate submissions", async () => {
    saveOnboardingDraft("account-a", 7, {
      ...EMPTY_PREFERENCES,
      preferred_name: "Chef Thabo",
    });
    mocks.save.mockRejectedValueOnce(new Error("Connection interrupted"));
    renderWithQuery(<Page />);

    const finish = await screen.findByRole("button", { name: /Build My MealMate Experience/i });
    fireEvent.click(finish);
    fireEvent.click(finish);

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).not.toHaveBeenCalled();

    const retryBtn = await screen.findAllByRole("button", { name: /Try again/i });
    mocks.save.mockResolvedValueOnce({ ok: true });
    fireEvent.click(retryBtn[0]!);

    await screen.findByRole("heading", { name: "Your MealMate experience is ready." });
    fireEvent.click(screen.getByRole("button", { name: /Start my journey/i }));

    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );
  });

  it("resumes only the current account's draft", async () => {
    saveOnboardingDraft("account-b", 4, { ...EMPTY_PREFERENCES, allergies: ["Milk"] });
    renderWithQuery(<Page />);
    await screen.findByRole("heading", { name: "Let's get you cooking." });
    expect(readOnboardingDraft("account-b")?.preferences.allergies).toEqual(["Milk"]);
  });

  it("sends completed accounts to /premium without replaying setup", async () => {
    mocks.get.mockResolvedValue({ ...EMPTY_PREFERENCES, onboarding_completed: true });
    renderWithQuery(<Page />);
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/premium", replace: true }),
    );
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("saves household size, goals, and preferences to Firestore at each step and resumes from remote step", async () => {
    renderWithQuery(<Page />);

    // Step 0: Household size + preferred name saved before moving to Step 1
    await screen.findByRole("heading", { name: "Let's get you cooking." });
    fireEvent.click(screen.getByRole("button", { name: "3 to 4 people (family)" }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await waitFor(() =>
      expect(mocks.save).toHaveBeenNthCalledWith(1, {
        data: expect.objectContaining({
          preferred_name: "Chef Thabo",
          household_size: "3 to 4 people (family)",
          meals_per_day: "3 to 4 people (family)",
          onboarding_step: 1,
          onboarding_completed: false,
        }),
      }),
    );

    // Step 1: Challenge saved before moving to Step 2
    await screen.findByRole("heading", { name: "What are your food goals?" });
    fireEvent.click(screen.getByRole("button", { name: "I eat too much takeaway." }));
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await waitFor(() =>
      expect(mocks.save).toHaveBeenNthCalledWith(2, {
        data: expect.objectContaining({
          challenges: ["I eat too much takeaway."],
          household_size: "3 to 4 people (family)",
          onboarding_step: 2,
          onboarding_completed: false,
        }),
      }),
    );

    await screen.findByRole("heading", { name: "How do you want to feel?" });

    // Unmount and simulate returning on a fresh device from saved Firestore state
    cleanup();
    localStorage.clear();
    mocks.save.mockClear();
    mocks.get.mockResolvedValueOnce({
      ...EMPTY_PREFERENCES,
      challenges: ["I eat too much takeaway."],
      household_size: "3 to 4 people (family)",
      meals_per_day: "3 to 4 people (family)",
      onboarding_step: 2,
      onboarding_completed: false,
    });

    renderWithQuery(<Page />);
    await screen.findByRole("heading", { name: "How do you want to feel?" });
  });

  it("auto-saves partially filled answers on page close and restores current step and partial fields upon re-authentication", async () => {
    renderWithQuery(<Page />);

    // Step 0: User edits preferred name and household size, then closes/refreshes before clicking Continue
    await screen.findByRole("heading", { name: "Let's get you cooking." });
    const nameInput = screen.getByLabelText(/What should MealMate call you\?/i);
    fireEvent.change(nameInput, { target: { value: "Thabo M." } });
    fireEvent.click(screen.getByRole("button", { name: "5+ people (large feast)" }));

    // Simulate closing/backgrounding tab before Continue
    fireEvent(window, new Event("pagehide"));

    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          preferred_name: "Thabo M.",
          household_size: "5+ people (large feast)",
          meals_per_day: "5+ people (large feast)",
          onboarding_step: 0,
          onboarding_completed: false,
        }),
      }),
    );

    // Now simulate re-authenticating on a fresh session (localStorage has an older stale step 0 draft,
    // while Firestore holds newer step 4 + preferred_name + household_size + goal + partial Halal selection)
    cleanup();
    mocks.save.mockClear();
    saveOnboardingDraft("account-a", 0, {
      ...EMPTY_PREFERENCES,
      updated_at: "2026-11-13T10:00:00.000Z",
    });
    mocks.get.mockResolvedValueOnce({
      ...EMPTY_PREFERENCES,
      preferred_name: "Thabo M.",
      household_size: "5+ people (large feast)",
      meals_per_day: "5+ people (large feast)",
      goal: "Eat healthier.",
      goals: ["Eat healthier."],
      dietary_restrictions: ["Halal"],
      onboarding_step: 4,
      onboarding_completed: false,
      updated_at: "2026-11-13T18:50:00.000Z",
    });

    renderWithQuery(<Page />);

    // Restores exact Firestore step 4 (Dietary restrictions & allergens) and Halal selection
    await screen.findByRole("heading", { name: "Dietary preferences & allergies" });
    expect(screen.getByRole("button", { name: "Halal" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("renders a language selection dropdown in the onboarding footer and translates onboarding text while preserving canonical values", async () => {
    const { container } = renderWithQuery(<Page />);

    await screen.findByRole("heading", { name: "Let's get you cooking." });

    const footer = container.querySelector("footer.onboarding-actions");
    expect(footer).not.toBeNull();

    const languageSelect = within(footer as HTMLElement).getByRole("combobox", {
      name: /Language/i,
    }) as HTMLSelectElement;
    expect(languageSelect.value).toBe("en");
    expect(languageSelect.options.length).toBe(11);

    // Initially no language-change re-fade before user interaction
    const fadeNodesInitial = container.querySelectorAll(".onboarding-lang-fade");
    expect(fadeNodesInitial.length).toBeGreaterThan(0);
    expect(fadeNodesInitial[0]?.getAttribute("data-lang-fade")).toBeNull();

    // Switch to isiZulu
    fireEvent.change(languageSelect, { target: { value: "zu" } });

    await screen.findByRole("heading", { name: "Hlela ikhishi lakho" });
    expect(localStorage.getItem("mealmate-lang")).toBe("zu");
    expect(screen.getByRole("button", { name: /Qhubeka/i })).toBeTruthy();
    expect(screen.getByLabelText(/I-MealMate kufanele ikubize ngokuthini\?/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Abantu abayi-3 to 4 (umndeni)" })).toBeTruthy();
    expect(container.querySelector(".onboarding-lang-fade")?.getAttribute("data-lang-fade")).toBe(
      "a",
    );

    // Selecting translated chip stores canonical value in Firestore
    fireEvent.click(screen.getByRole("button", { name: "Abantu abayi-3 to 4 (umndeni)" }));
    fireEvent.click(screen.getByRole("button", { name: /Qhubeka/i }));

    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          household_size: "3 to 4 people (family)",
          meals_per_day: "3 to 4 people (family)",
          onboarding_step: 1,
        }),
      }),
    );

    // Step 1 heading should also be displayed in isiZulu
    await screen.findByRole("heading", { name: "Beka izinhloso zakho zokupheka" });

    // Switch to Afrikaans
    const zuSelect = within(footer as HTMLElement).getByRole("combobox", { name: /Ulimi/i });
    fireEvent.change(zuSelect, { target: { value: "af" } });

    await screen.findByRole("heading", { name: "Stel jou kookdoelwitte" });
    expect(localStorage.getItem("mealmate-lang")).toBe("af");
    expect(screen.getByRole("button", { name: /Gaan voort/i })).toBeTruthy();
    expect(container.querySelector(".onboarding-lang-fade")?.getAttribute("data-lang-fade")).toBe(
      "b",
    );

    // Switch back to English
    const afSelect = within(footer as HTMLElement).getByRole("combobox", { name: /Taal/i });
    fireEvent.change(afSelect, { target: { value: "en" } });

    await screen.findByRole("heading", { name: "What are your food goals?" });
    expect(localStorage.getItem("mealmate-lang")).toBe("en");
    expect(container.querySelector(".onboarding-lang-fade")?.getAttribute("data-lang-fade")).toBe(
      "a",
    );
  });
});
