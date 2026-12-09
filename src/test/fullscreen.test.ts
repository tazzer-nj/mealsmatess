import { describe, expect, it, vi } from "vitest";
import {
  enterFullscreen,
  exitFullscreen,
  getFullscreenElement,
  isFullscreenSupported,
  toggleFullscreen,
} from "@/lib/fullscreen";

function fakeDocument(supported = true) {
  const doc = {
    documentElement: {},
    fullscreenElement: null as Element | null,
    exitFullscreen: vi.fn(async () => {
      doc.fullscreenElement = null;
    }),
  } as unknown as Document & {
    fullscreenElement: Element | null;
    exitFullscreen: () => Promise<void>;
  };

  if (supported) {
    doc.documentElement.requestFullscreen = vi.fn(async () => {
      doc.fullscreenElement = doc.documentElement;
    });
  }

  return doc;
}

describe("fullscreen helpers", () => {
  it("enters, reports, and exits fullscreen", async () => {
    const doc = fakeDocument();

    expect(isFullscreenSupported(doc)).toBe(true);
    expect(await enterFullscreen(doc)).toBe(true);
    expect(getFullscreenElement(doc)).toBe(doc.documentElement);

    expect(await exitFullscreen(doc)).toBe(true);
    expect(getFullscreenElement(doc)).toBeNull();
  });

  it("toggles between fullscreen states", async () => {
    const doc = fakeDocument();

    expect(await toggleFullscreen(doc)).toBe(true);
    expect(await toggleFullscreen(doc)).toBe(false);
  });

  it("fails safely when the browser does not support fullscreen", async () => {
    const doc = fakeDocument(false);

    expect(isFullscreenSupported(doc)).toBe(false);
    expect(await enterFullscreen(doc)).toBe(false);
    expect(await exitFullscreen(doc)).toBe(false);
  });
});
