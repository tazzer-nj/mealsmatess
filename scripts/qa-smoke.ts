// Mobile / in-app-browser smoke checks.
// Run with: npm i -D playwright-core && npx tsx scripts/qa-smoke.ts
import { chromium, devices, type Browser, type Page } from "playwright-core";
import { detectInAppBrowser, isInAppBrowser } from "../src/lib/in-app-browser";
import { sanitizeAuthRedirect } from "../src/lib/auth-redirect";

const BASE = process.env["QA_BASE_URL"] ?? "http://localhost:3000";
const CHROMIUM = process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium";
const INSTAGRAM_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 320.0.0.0.0 Android";
const ANDROID_WEBVIEW_UA =
  "Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.0.0 Mobile Safari/537.36";

let failures = 0;
function check(name: string, condition: boolean, detail = "") {
  if (condition) {
    console.log(`PASS ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

function unitChecks() {
  check("detects Instagram in-app browser", detectInAppBrowser(INSTAGRAM_UA) === "Instagram");
  check("detects Android WebView", detectInAppBrowser(ANDROID_WEBVIEW_UA) === "In-app browser");
  check(
    "does not flag normal Chrome",
    !isInAppBrowser(
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    ),
  );
  check("rejects open redirect", sanitizeAuthRedirect("https://evil.example") === null);
  check("rejects protocol-relative redirect", sanitizeAuthRedirect("//evil.example") === null);
  check(
    "keeps same-origin redirect",
    sanitizeAuthRedirect("/recipes?c=Dinner") === "/recipes?c=Dinner",
  );
}

async function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function visit(page: Page, path: string) {
  const response = await page.goto(`${BASE}${path}`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await page.waitForTimeout(1200);
  return response;
}

async function checkRoute(page: Page, path: string, expectText: string) {
  const errors = await collectPageErrors(page);
  const response = await visit(page, path);
  const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  check(
    `${path} renders (${response?.status() ?? "no response"})`,
    Boolean(response && response.status() < 500),
  );
  check(`${path} is not blank`, body.trim().length > 20);
  check(
    `${path} contains "${expectText}"`,
    body.toLowerCase().includes(expectText.toLowerCase()),
    body.slice(0, 180),
  );
  check(`${path} has no uncaught page errors`, errors.length === 0, errors.join(" | "));
}

async function overflow(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
}

async function run() {
  unitChecks();

  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      executablePath: CHROMIUM,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });

    const mobile = await browser.newContext({
      ...devices["Pixel 7"],
      userAgent: INSTAGRAM_UA,
      permissions: [],
    });
    const page = await mobile.newPage();
    await checkRoute(page, "/", "mealmate");
    await checkRoute(page, "/auth", "sign in");
    await checkRoute(page, "/auth?redirect=https%3A%2F%2Fevil.example", "sign in");
    await checkRoute(page, "/premium", "sign in");
    await checkRoute(page, "/recipes", "sign in");
    await checkRoute(page, "/chat", "sign in");
    await checkRoute(page, "/pantry", "sign in");
    await checkRoute(page, "/scan", "sign in");
    await checkRoute(page, "/settings", "sign in");
    await checkRoute(page, "/this-route-does-not-exist", "sign in");

    const size = await overflow(page);
    check(
      "no horizontal overflow at 412px",
      size.scrollWidth <= size.clientWidth + 2,
      JSON.stringify(size),
    );

    const theme = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement);
      return {
        background: styles.getPropertyValue("--background").trim(),
        primary: styles.getPropertyValue("--primary").trim(),
        accent: styles.getPropertyValue("--accent").trim(),
      };
    });
    check("default ivory background", theme.background === "#fbf7ef", JSON.stringify(theme));
    check("default sage primary", theme.primary === "#4f7355", JSON.stringify(theme));
    check("default peach accent", theme.accent === "#f7dcc8", JSON.stringify(theme));

    await visit(page, "/auth");
    const emailButton = page.getByRole("button", { name: /continue with email/i }).first();
    check("email fallback button is visible in Instagram WebView", await emailButton.isVisible());
    await emailButton.click();
    await page.waitForTimeout(500);
    const emailField = page.locator('input[type="email"], input[autocomplete="email"]').first();
    check("email form opens inside Instagram WebView", await emailField.isVisible());

    await mobile.close();

    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktop.newPage();
    await checkRoute(desktopPage, "/", "mealmate");
    await desktop.close();
  } finally {
    await browser?.close();
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exitCode = 1;
  } else {
    console.log("\nAll smoke checks passed");
  }
}

run().catch((error) => {
  console.error("QA run crashed", error);
  process.exitCode = 1;
});
