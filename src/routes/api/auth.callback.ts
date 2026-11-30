import { createFileRoute } from "@tanstack/react-router";
import { retiredWhopSignIn } from "@/server/whop-auth-retired";

// This is the legacy Whop OAuth callback, not the Google callback at /auth/callback.
export const Route = createFileRoute("/api/auth/callback")({
  server: { handlers: { GET: () => retiredWhopSignIn() } },
});
