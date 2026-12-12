import { describe, expect, it } from "vitest";
import { detectInAppBrowser, isAndroid, isInAppBrowser, isIOS } from "@/lib/in-app-browser";

const INSTAGRAM_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 Instagram 320.0.0.0";

describe("in-app browser detection", () => {
  it("detects Instagram on Android", () => {
    expect(detectInAppBrowser(INSTAGRAM_ANDROID)).toBe("Instagram");
    expect(isInAppBrowser(INSTAGRAM_ANDROID)).toBe(true);
    expect(isAndroid(INSTAGRAM_ANDROID)).toBe(true);
  });

  it("detects generic Android WebViews", () => {
    const ua =
      "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/115.0 Mobile Safari/537.36; wv";
    expect(detectInAppBrowser(ua)).toBe("In-app browser");
  });

  it("does not flag desktop Chrome", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    expect(detectInAppBrowser(ua)).toBeNull();
  });

  it("does not flag iOS Safari", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    expect(detectInAppBrowser(ua)).toBeNull();
    expect(isIOS(ua)).toBe(true);
  });

  it("flags iOS WebViews without a Safari token", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
    expect(detectInAppBrowser(ua)).toBe("In-app browser");
  });
});
