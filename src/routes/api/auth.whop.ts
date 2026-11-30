import { createFileRoute } from "@tanstack/react-router";
import { retiredWhopSignIn } from "@/server/whop-auth-retired";

export const Route = createFileRoute("/api/auth/whop")({
  server: { handlers: { GET: () => retiredWhopSignIn() } },
});
