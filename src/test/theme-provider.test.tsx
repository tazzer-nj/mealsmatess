import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FREE_THEMES,
  MEALMATE_THEMES,
  PREMIUM_THEMES,
  THEME_BOOT_SCRIPT,
  THEME_V2_STORAGE_KEY,
} from "@/lib/themes";

const mockGetMyTheme = vi.fn();
const mockSaveMyTheme = vi.fn();
const mockUseSession = vi.fn();

vi.mock("@/lib/preferences.functions", () => ({
  getMyTheme: (...args: unknown[]) => mockGetMyTheme(...args),
  saveMyTheme: (...args: unknown[]) => mockSaveMyTheme(...args),
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => mockUseSession(),
}));

import { ThemeProvider, useTheme } from "@/components/theme-provider";

function Harness() {
  const {
    mode,
    resolved,
    setMode,
    activeThemeId,
    displayThemeId,
    previewThemeId,
    saveStatus,
    saveError,
    pendingThemeId,
    previewTheme,
    cancelPreview,
    applyTheme,
    retrySave,
  } = useTheme();
  return (
    <div>
      <span data-testid="mode">{mode}</span>
      <span data-testid="resolved">{resolved}</span>
      <span data-testid="active-id">{activeThemeId}</span>
      <span data-testid="display-id">{displayThemeId}</span>
      <span data-testid="preview-id">{previewThemeId ?? "none"}</span>
      <span data-testid="save-status">{saveStatus}</span>
      <span data-testid="save-error">{saveError ?? ""}</span>
      <span data-testid="pending-id">{pendingThemeId ?? ""}</span>

      <button type="button" onClick={() => setMode("light")}>
        Light
      </button>
      <button type="button" onClick={() => setMode("dark")}>
        Dark
      </button>
      <button type="button" onClick={() => setMode("dark-premium")}>
        Dark Premium
      </button>
      <button type="button" onClick={() => setMode("system")}>
        System
      </button>

      <button type="button" onClick={() => previewTheme("ocean")}>
        Preview Ocean
      </button>
      <button type="button" onClick={() => previewTheme("matcha")}>
        Preview Matcha
      </button>
      <button type="button" onClick={() => cancelPreview()}>
        Cancel Preview
      </button>
      <button type="button" onClick={() => void applyTheme("midnight-black")}>
        Apply Black
      </button>
      <button type="button" onClick={() => void applyTheme("matcha")}>
        Apply Matcha
      </button>
      <button type="button" onClick={() => void applyTheme("midnight")}>
        Apply Midnight
      </button>
      <button type="button" onClick={() => void retrySave()}>
        Retry Save
      </button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  document.cookie = "mealmate_theme_v2=; Path=/; Max-Age=0";
  document.documentElement.className = "";
  document.documentElement.style.cssText = "";
  delete document.documentElement.dataset["theme"];
  delete document.documentElement.dataset["appTheme"];
  delete document.documentElement.dataset["mascot"];
  document.head.innerHTML = '<meta name="theme-color" content="#fafafa" />';

  mockGetMyTheme.mockReset();
  mockSaveMyTheme.mockReset();
  mockUseSession.mockReset();
  mockUseSession.mockReturnValue({ user: null, loading: false, firebaseUser: null });
  mockGetMyTheme.mockResolvedValue({ themeId: null, updatedAt: null });
  mockSaveMyTheme.mockResolvedValue({
    ok: true,
    themeId: "midnight-black",
    updatedAt: "2026-01-01",
  });

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(cleanup);

describe("Theme registry & global ThemeProvider", () => {
  it("defines default black and white themes plus 6 exclusive Premium themes with complete tokens", () => {
    expect(FREE_THEMES.map((t) => t.id)).toEqual([
      "classic-light",
      "minimal-white",
      "midnight-black",
    ]);
    expect(PREMIUM_THEMES.map((t) => t.id)).toEqual([
      "cherry",
      "midnight",
      "lavender-dream",
      "ocean",
      "matcha",
      "sunset",
    ]);
    expect(MEALMATE_THEMES).toHaveLength(9);

    for (const theme of MEALMATE_THEMES) {
      expect(theme.tokens.background).toBeTruthy();
      expect(theme.tokens.foreground).toBeTruthy();
      expect(theme.tokens.card).toBeTruthy();
      expect(theme.tokens.primary).toBeTruthy();
      expect(theme.tokens.navBackground).toBeTruthy();
      expect(theme.tokens.headerBackground).toBeTruthy();
      expect(theme.tokens.themeColor).toBeTruthy();
    }
  });

  it("switches immediately and preserves Default White, Default Black, and Dark Premium compatibility", () => {
    const view = render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Dark Premium" }));
    expect(screen.getByTestId("mode")).toHaveTextContent("dark-premium");
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark-premium");
    expect(screen.getByTestId("active-id")).toHaveTextContent("midnight");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("dark-premium")).toBe(true);
    expect(document.documentElement.dataset["theme"]).toBe("dark-premium");
    expect(document.documentElement.dataset["appTheme"]).toBe("midnight");
    expect(localStorage.getItem("mealmate-theme")).toBe("dark-premium");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#0d1126",
    );

    view.unmount();
    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("mode")).toHaveTextContent("dark-premium");
    expect(screen.getByTestId("active-id")).toHaveTextContent("midnight");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("dark-premium")).toBe(false);
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(document.documentElement.dataset["appTheme"]).toBe("midnight-black");

    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("dark-premium")).toBe(false);
    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(document.documentElement.dataset["appTheme"]).toBe("classic-light");
  });

  it("defaults new users to the warm ivory theme even when the device prefers dark", async () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("active-id")).toHaveTextContent("classic-light"));
    expect(document.documentElement.dataset["appTheme"]).toBe("classic-light");
    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--background")).toBe("#fbf7ef");
  });

  it("applies every theme token and returns all 6 mascot artworks across the 6 exclusive themes", async () => {
    mockUseSession.mockReturnValue({
      user: { id: "user-1", email: "chef@mealmate.app", displayName: "Chef" },
      loading: false,
      firebaseUser: null,
    });
    mockSaveMyTheme.mockImplementation(async ({ data }: { data: { themeId: string } }) => ({
      ok: true,
      themeId: data.themeId,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));

    function AllThemeTester() {
      const { applyTheme, activeThemeId } = useTheme();
      return (
        <div>
          <span data-testid="current">{activeThemeId}</span>
          {MEALMATE_THEMES.map((t) => (
            <button key={t.id} type="button" onClick={() => void applyTheme(t.id)}>
              {t.id}
            </button>
          ))}
        </div>
      );
    }

    render(
      <ThemeProvider>
        <AllThemeTester />
      </ThemeProvider>,
    );

    for (const theme of MEALMATE_THEMES) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: theme.id }));
      });
      await waitFor(() => expect(screen.getByTestId("current")).toHaveTextContent(theme.id));
      expect(document.documentElement.dataset["appTheme"]).toBe(theme.id);
      expect(document.documentElement.style.getPropertyValue("--background")).toBe(
        theme.tokens.background,
      );
      expect(document.documentElement.style.getPropertyValue("--card")).toBe(theme.tokens.card);
      expect(document.documentElement.style.getPropertyValue("--periwinkle")).toBe(
        theme.tokens.periwinkle,
      );
      expect(document.documentElement.classList.contains("dark")).toBe(
        theme.colorScheme === "dark",
      );
      expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
        theme.tokens.themeColor,
      );
    }

    const matcha = MEALMATE_THEMES.find((t) => t.id === "matcha")!;
    const midnight = MEALMATE_THEMES.find((t) => t.id === "midnight")!;
    const cherry = MEALMATE_THEMES.find((t) => t.id === "cherry")!;
    const logoSet = new Set(PREMIUM_THEMES.map((t) => t.mascotImage));
    expect(logoSet).toEqual(
      new Set([
        "/mascots/mascot-cherry.webp",
        "/mascots/mascot-midnight.webp",
        "/mascots/mascot-lavender.jpg",
        "/mascots/mascot-ocean.webp",
        "/mascots/mascot-matcha.webp",
        "/mascots/mascot-sunset.webp",
      ]),
    );
    expect(matcha.tokens.primary).toBe("#22c55e");
    expect(midnight.mascotImage).toBe("/mascots/mascot-midnight.webp");
    expect(cherry.mascotImage).toBe("/mascots/mascot-cherry.webp");
  });

  it("restores a saved device theme after mount without a hydration mismatch", async () => {
    localStorage.setItem(THEME_V2_STORAGE_KEY, "sunset");

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("display-id")).toHaveTextContent("sunset"));
    expect(document.documentElement.dataset["appTheme"]).toBe("sunset");
  });

  it("applies an account theme that arrives before the saved device theme is restored", async () => {
    localStorage.setItem(THEME_V2_STORAGE_KEY, "sunset");
    mockUseSession.mockReturnValue({
      user: { id: "user-88", email: "sam@mealmate.app", displayName: "Sam" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({
      themeId: "ocean",
      scheme: null,
      updatedAt: "2026-01-02T00:00:00.000Z",
    });

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("active-id")).toHaveTextContent("ocean"));
    expect(document.documentElement.dataset["appTheme"]).toBe("ocean");

    fireEvent.click(screen.getByRole("button", { name: "Apply Matcha" }));
    await waitFor(() => expect(screen.getByTestId("active-id")).toHaveTextContent("matcha"));
    expect(document.documentElement.dataset["appTheme"]).toBe("matcha");
  });

  it("boots onboarding with the saved theme so preferences apply everywhere", () => {
    localStorage.setItem(THEME_V2_STORAGE_KEY, "ocean");
    window.history.pushState({}, "", "/onboarding");
    window.eval(THEME_BOOT_SCRIPT);
    expect(document.documentElement.dataset["appTheme"]).toBe("ocean");
    window.history.pushState({}, "", "/");
  });

  it("boots from the theme cookie when in-app browser storage is unavailable", () => {
    localStorage.clear();
    document.cookie = "mealmate_theme_v2=sunset%3Adark; Path=/";
    window.eval(THEME_BOOT_SCRIPT);
    expect(document.documentElement.dataset["appTheme"]).toBe("sunset");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("keeps the device theme when the account only returns a locked fallback", async () => {
    localStorage.setItem(THEME_V2_STORAGE_KEY, "sunset");
    document.cookie = "mealmate_theme_v2=sunset%3Adark; Path=/";
    mockUseSession.mockReturnValue({
      user: { id: "user-locked", email: "locked@mealmate.app", displayName: "Locked" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({
      themeId: "classic-light",
      scheme: null,
      updatedAt: "2026-02-01T10:00:00.000Z",
      fallbackFrom: "sunset",
    });

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("active-id")).toHaveTextContent("classic-light"));
    expect(localStorage.getItem(THEME_V2_STORAGE_KEY)).toBe("sunset");
    expect(document.cookie).toContain("mealmate_theme_v2=sunset%3Adark");
  });

  it("restores saved account theme automatically across devices and avoids flash via THEME_BOOT_SCRIPT", async () => {
    localStorage.setItem(THEME_V2_STORAGE_KEY, "ocean");
    window.eval(THEME_BOOT_SCRIPT);
    expect(document.documentElement.dataset["appTheme"]).toBe("ocean");
    expect(document.documentElement.style.getPropertyValue("--background")).toBe("#eff6fc");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#eff6fc",
    );

    mockUseSession.mockReturnValue({
      user: { id: "user-42", email: "tina@example.com", displayName: "Tina" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({
      themeId: "midnight",
      updatedAt: "2026-02-01T10:00:00.000Z",
    });

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(mockGetMyTheme).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("active-id")).toHaveTextContent("midnight"));
    expect(localStorage.getItem(THEME_V2_STORAGE_KEY)).toBe("midnight");
    expect(document.documentElement.style.getPropertyValue("--background")).toBe("#0d1126");
  });

  it("explains why unauthenticated users cannot save themes to an account", async () => {
    mockUseSession.mockReturnValue({ user: null, loading: false, firebaseUser: null });

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Black" }));
    });
    expect(mockSaveMyTheme).not.toHaveBeenCalled();
    expect(screen.getByTestId("save-status")).toHaveTextContent("unauthenticated");
    expect(screen.getByTestId("save-error").textContent).toMatch(/Sign in to save/i);
    expect(screen.getByTestId("active-id")).toHaveTextContent("midnight-black");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Matcha" }));
    });
    expect(screen.getByTestId("active-id")).toHaveTextContent("midnight-black");
    expect(screen.getByTestId("save-error").textContent).toMatch(/Premium account/i);
  });

  it("keeps a free theme on this device when subscription verification is unavailable", async () => {
    mockUseSession.mockReturnValue({
      user: { id: "user-77", email: "sam@mealmate.app", displayName: "Sam" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({ themeId: "classic-light", updatedAt: null });
    mockSaveMyTheme.mockRejectedValueOnce(
      new Error("Subscription verification is temporarily unavailable. Please try again."),
    );

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(mockGetMyTheme).toHaveBeenCalledTimes(1));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Black" }));
    });

    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveTextContent("saved"));
    expect(screen.getByTestId("active-id")).toHaveTextContent("midnight-black");
    expect(document.documentElement.dataset["appTheme"]).toBe("midnight-black");
    expect(localStorage.getItem(THEME_V2_STORAGE_KEY)).toBe("midnight-black");
  });

  it("reverts display to previous saved theme, surfaces error, and allows retry when account save fails", async () => {
    mockUseSession.mockReturnValue({
      user: { id: "user-9", email: "alex@example.com", displayName: "Alex" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({ themeId: "midnight-black", updatedAt: null });
    mockSaveMyTheme.mockRejectedValueOnce(new Error("Connection timeout"));

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("active-id")).toHaveTextContent("midnight-black"),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Matcha" }));
    });

    expect(screen.getByTestId("save-status")).toHaveTextContent("error");
    expect(screen.getByTestId("save-error").textContent).toMatch(/Connection issue|timeout/i);
    expect(screen.getByTestId("pending-id")).toHaveTextContent("matcha");
    expect(screen.getByTestId("display-id")).toHaveTextContent("midnight-black");
    expect(screen.getByTestId("active-id")).toHaveTextContent("midnight-black");

    mockSaveMyTheme.mockResolvedValueOnce({
      ok: true,
      themeId: "matcha",
      updatedAt: "2026-02-02T00:00:00.000Z",
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry Save" }));
    });

    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveTextContent("saved"));
    expect(screen.getByTestId("active-id")).toHaveTextContent("matcha");
    expect(screen.getByTestId("display-id")).toHaveTextContent("matcha");
    expect(screen.getByTestId("preview-id")).toHaveTextContent("none");
  });

  it("keeps the chosen premium theme when pressing Dark or Light and switches to its dark or light variant", async () => {
    mockUseSession.mockReturnValue({
      user: { id: "user-77", email: "sam@mealmate.app", displayName: "Sam" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({ themeId: "classic-light", scheme: null, updatedAt: null });
    mockSaveMyTheme.mockImplementation(
      async ({ data }: { data: { themeId: string; scheme?: "light" | "dark" } }) => ({
        ok: true,
        themeId: data.themeId,
        scheme: data.scheme ?? "light",
        updatedAt: "2026-02-02T00:00:00.000Z",
      }),
    );

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() => expect(mockGetMyTheme).toHaveBeenCalledTimes(1));

    // Pick Ocean (light premium theme) then press Dark -> should apply Ocean Dark, not Default Black
    fireEvent.click(screen.getByRole("button", { name: "Preview Ocean" }));
    await act(async () => {
      await waitFor(() => expect(screen.getByTestId("display-id")).toHaveTextContent("ocean"));
    });
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));
    expect(screen.getByTestId("display-id")).toHaveTextContent("ocean");
    expect(document.documentElement.dataset["appTheme"]).toBe("ocean");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#0c1622",
    );

    // Apply Matcha (dark premium theme) then press Light -> should keep Matcha and switch to Matcha Light
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply Matcha" }));
    });
    await waitFor(() => expect(screen.getByTestId("active-id")).toHaveTextContent("matcha"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Light" }));
    });
    expect(screen.getByTestId("active-id")).toHaveTextContent("matcha");
    expect(document.documentElement.dataset["appTheme"]).toBe("matcha");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#f4f9f1",
    );
    expect(mockSaveMyTheme).toHaveBeenLastCalledWith({
      data: { themeId: "matcha", scheme: "light" },
    });
  });

  it("forces the default onboarding theme without overwriting the saved account theme", async () => {
    localStorage.setItem(THEME_V2_STORAGE_KEY, "midnight-black");
    mockUseSession.mockReturnValue({
      user: { id: "user-1", email: "user@mealmate.app", displayName: "User" },
      loading: false,
      firebaseUser: null,
    });
    mockGetMyTheme.mockResolvedValue({ themeId: "midnight-black", updatedAt: null });

    const { rerender } = render(
      <ThemeProvider forceThemeId="classic-light">
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("display-id")).toHaveTextContent("classic-light"),
    );
    expect(document.documentElement.dataset["appTheme"]).toBe("classic-light");
    await waitFor(() =>
      expect(screen.getByTestId("active-id")).toHaveTextContent("midnight-black"),
    );

    rerender(
      <ThemeProvider forceThemeId={null}>
        <Harness />
      </ThemeProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("display-id")).toHaveTextContent("midnight-black"),
    );
    expect(localStorage.getItem(THEME_V2_STORAGE_KEY)).toBe("midnight-black");
  });
});
