import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { BottomNav } from "@/components/bottom-nav";
import { DesktopNav } from "@/components/desktop-nav";

const DESTINATIONS = [
  { path: "/", label: "Home", desktopLabel: "Home", heading: "Home page" },
  { path: "/restaurants", label: "Dining", desktopLabel: "Dining", heading: "Dining page" },
  {
    path: "/chat",
    label: "Mia, your kitchen companion",
    desktopLabel: "Mia",
    heading: "Mia page",
  },
  { path: "/planner", label: "Planner", desktopLabel: "Planner", heading: "Planner page" },
  { path: "/profile", label: "Profile", desktopLabel: "Profile", heading: "Profile page" },
] as const;

function renderNav(component: "bottom" | "desktop", initialPath = "/") {
  const root = createRootRoute({
    component: () => (
      <>
        {component === "bottom" ? <BottomNav /> : <DesktopNav />}
        <Outlet />
      </>
    ),
  });
  const routes = DESTINATIONS.map((destination) =>
    createRoute({
      getParentRoute: () => root,
      path: destination.path,
      component: () => <h1>{destination.heading}</h1>,
    }),
  );
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(cleanup);

describe("Primary navigation", () => {
  it.each(DESTINATIONS)("mobile nav opens $path", async ({ path, label }) => {
    const router = renderNav("bottom");
    await router.load();
    fireEvent.click(await screen.findByRole("link", { name: label }));
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
  });

  it.each(DESTINATIONS)("desktop nav opens $path", async ({ path, desktopLabel }) => {
    const router = renderNav("desktop");
    await router.load();
    fireEvent.click(await screen.findByRole("link", { name: desktopLabel }));
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
  });

  it("marks the current page for assistive technology", async () => {
    renderNav("bottom", "/chat");
    await screen.findByRole("heading", { name: "Mia page" });
    expect(screen.getByRole("link", { name: "Mia, your kitchen companion" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
