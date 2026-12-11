import { afterEach, describe, expect, it, vi } from "vitest";
import { configuredProviders, parsePicjumboSearch } from "@/lib/recipe-images.server";

vi.mock("@/server/firebase-admin", () => ({
  firebaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null }) }) }),
      upsert: vi.fn(),
    }),
  },
}));

vi.mock("@/lib/ai-engine.server", () => ({
  generateAiImage: vi.fn(),
  generateAiObject: vi.fn(),
}));

const html = `
<div class="masonry_item photo_item" itemscope itemtype="http://schema.org/ImageObject">
  <a aria-label="Chicken Meat in a Pan" href="https://picjumbo.com/chicken-meat-in-a-pan/" class="image">
    <picture>
      <img itemprop="contentUrl" class="image"
           src="//i0.wp.com/picjumbo.com/wp-content/uploads/chicken-meat-in-a-pan-free-photo.jpg?w=600&quality=80"
           title="Chicken Meat in a Pan Free Photo" alt="Chicken Meat in a Pan Free Photo">
    </picture>
    <h3 itemprop="name">Chicken Meat in a Pan</h3>
  </a>
  <meta itemprop="keywords" content="Chicken, Cooking, Pan, Food, ">
</div>
<div class="masonry_item photo_item" itemscope itemtype="http://schema.org/ImageObject">
  <a aria-label="Lemon Pasta" href="https://picjumbo.com/lemon-pasta/" class="image">
    <img itemprop="contentUrl" src="https://i0.wp.com/picjumbo.com/wp-content/uploads/lemon-pasta.jpg?w=600&quality=80">
    <h3 itemprop="name">Lemon &amp; Herb Pasta</h3>
  </a>
  <meta itemprop="keywords" content="Pasta, Lemon, ">
</div>
`;

describe("Picjumbo image provider", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("parses search result cards into secure, high-resolution candidates", () => {
    const results = parsePicjumboSearch(html);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      provider: "Picjumbo",
      id: "chicken-meat-in-a-pan",
      pageUrl: "https://picjumbo.com/chicken-meat-in-a-pan/",
      url: "https://i0.wp.com/picjumbo.com/wp-content/uploads/chicken-meat-in-a-pan-free-photo.jpg?w=1200&quality=80",
      thumb:
        "https://i0.wp.com/picjumbo.com/wp-content/uploads/chicken-meat-in-a-pan-free-photo.jpg?w=400&quality=70",
      photographer: "picjumbo",
    });
    expect(results[0]!.title).toContain("Chicken Meat in a Pan");
    expect(results[1]!.title).toContain("Lemon & Herb Pasta");
  });

  it("ignores malformed cards without a photo URL", () => {
    expect(parsePicjumboSearch('<div class="masonry_item photo_item"></div>')).toEqual([]);
  });

  it("is enabled by default and can be disabled explicitly", () => {
    vi.stubEnv("PICJUMBO_ENABLED", "");
    expect(configuredProviders()).toContain("Picjumbo");
    vi.stubEnv("PICJUMBO_ENABLED", "false");
    expect(configuredProviders()).not.toContain("Picjumbo");
  });
});
