import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MiaWelcomeCard } from "@/components/mia-welcome-card";

describe("Mia welcome card", () => {
  it("introduces Mia without AI Chef branding", () => {
    render(<MiaWelcomeCard mood="happy" />);

    expect(screen.getByRole("heading", { name: "Hi, I'm Mia." })).toBeInTheDocument();
    expect(screen.getByText("Your kitchen companion")).toBeInTheDocument();
    expect(screen.getByAltText("Mia (Happy)")).toBeInTheDocument();
    expect(screen.queryByText(/AI Chef/i)).not.toBeInTheDocument();
  });
});
