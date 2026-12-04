import { describe, expect, it } from "vitest";
import { buildExternalBrowserUrl, detectInAppBrowser } from "@/lib/in-app-browser";

const ANDROID_INSTAGRAM =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 320.0.0.0.1";
const IOS_INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0.0.1";

describe("in-app browser recovery", () => {
  it("detects Instagram on Android and iOS", () => {
    expect(detectInAppBrowser(ANDROID_INSTAGRAM)).toBe("Instagram");
    expect(detectInAppBrowser(IOS_INSTAGRAM)).toBe("Instagram");
  });

  it("builds an Android Chrome intent with a browser fallback", () => {
    const url = "https://mealsmates.site/auth?redirect=%2Fpremium";
    const external = buildExternalBrowserUrl(url, ANDROID_INSTAGRAM);
    expect(external).toContain("intent://mealsmates.site/auth?redirect=%2Fpremium");
    expect(external).toContain("package=com.android.chrome");
    expect(external).toContain("S.browser_fallback_url=");
    expect(external).toContain(encodeURIComponent(url));
  });

  it("builds an x-safari link on iOS", () => {
    expect(buildExternalBrowserUrl("https://mealsmates.site/premium", IOS_INSTAGRAM)).toBe(
      "x-safari-https://mealsmates.site/premium",
    );
  });

  it("refuses unsafe schemes", () => {
    expect(buildExternalBrowserUrl("javascript:alert(1)", ANDROID_INSTAGRAM)).toBeNull();
  });
});
