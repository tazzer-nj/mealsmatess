import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfflineBanner } from "@/components/offline-banner";

const originalOnLine = navigator.onLine;

afterEach(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: originalOnLine });
});

describe("OfflineBanner", () => {
  it("explains that saved content remains available while offline", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });

    render(<OfflineBanner />);

    expect(screen.getByRole("status")).toHaveTextContent("You're offline");
    expect(screen.getByRole("status")).toHaveTextContent("Saved content is still available");
  });

  it("stays hidden while online", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    render(<OfflineBanner />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("treats a navigator without onLine as online during server rendering", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: undefined });

    render(<OfflineBanner />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
