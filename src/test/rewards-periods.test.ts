import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/firebase-admin", () => ({
  firebaseAdmin: { from: vi.fn() },
  incrementUserStats: vi.fn(),
}));

import { dayKey, monthKey, previousDayKey, weekKey } from "@/lib/xp.server";

describe("Reward period boundaries", () => {
  it("uses the user's timezone for daily resets", () => {
    const instant = new Date("2026-12-03T22:30:00.000Z");
    expect(dayKey(instant, "Africa/Johannesburg")).toBe("2026-12-04");
    expect(dayKey(instant, "America/Los_Angeles")).toBe("2026-12-03");
    expect(dayKey(instant, "UTC")).toBe("2026-12-03");
  });

  it("handles month and previous-day boundaries", () => {
    expect(previousDayKey("2026-03-01")).toBe("2026-02-28");
    expect(previousDayKey("2026-01-01")).toBe("2025-12-31");
    expect(monthKey(new Date("2026-12-31T23:30:00.000Z"), "Africa/Johannesburg")).toBe("2027-01");
  });

  it("produces stable ISO week keys in local time", () => {
    expect(weekKey(new Date("2026-12-03T12:00:00.000Z"), "UTC")).toMatch(/^2026-W\d{2}$/);
    expect(weekKey(new Date("2026-01-01T12:00:00.000Z"), "UTC")).toMatch(/^2026-W\d{2}$/);
  });
});
