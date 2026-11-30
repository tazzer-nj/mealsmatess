// Whop remains available for billing, but is no longer offered as a sign-in provider.
// Existing sessions are not revoked here; account migration needs separate verification.
export function retiredWhopSignIn(): Response {
  return Response.json(
    { error: "Whop sign-in is no longer available. Please sign in with Google or email." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
