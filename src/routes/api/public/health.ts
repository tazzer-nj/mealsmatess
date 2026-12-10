import { createFileRoute } from "@tanstack/react-router";
import { getFirebaseClientConfigStatus } from "@/lib/firebase";
import { getFirebaseAdminConfigStatus, getFirebaseAdminFirestore } from "@/server/firebase-admin";

const FIRESTORE_PROBE_TTL_MS = 60_000;
let firestoreProbe: { checkedAt: number; error: string | null } | null = null;

async function probeFirestore(): Promise<string | null> {
  if (firestoreProbe && Date.now() - firestoreProbe.checkedAt < FIRESTORE_PROBE_TTL_MS) {
    return firestoreProbe.error;
  }
  let error: string | null = null;
  try {
    // A missing document still proves reads are not quota-blocked.
    await getFirebaseAdminFirestore().collection("system").doc("health").get();
  } catch (cause) {
    error = cause instanceof Error ? cause.message.slice(0, 300) : String(cause).slice(0, 300);
  }
  firestoreProbe = { checkedAt: Date.now(), error };
  return error;
}

export const Route = createFileRoute("/api/public/health")({
  server: {
    handlers: {
      GET: async () => {
        const client = getFirebaseClientConfigStatus();
        const admin = getFirebaseAdminConfigStatus();
        const isVercelProd = process.env["VERCEL_ENV"] === "production";
        const firestoreError = admin.configured ? await probeFirestore() : null;
        const healthy =
          client.configured &&
          !firestoreError &&
          (!isVercelProd ||
            (admin.configured &&
              !admin.usesPreviewDatabaseFallback &&
              !client.usingPreviewFallback));

        const payload = {
          ok: healthy,
          status: firestoreError ? "degraded" : healthy ? "ok" : "misconfigured",
          environment:
            process.env["VERCEL_ENV"]?.trim() ||
            (process.env["VERCEL"] === "1" ? "vercel" : "local"),
          commitSha: process.env["VERCEL_GIT_COMMIT_SHA"]?.trim() || null,
          firebase: {
            clientConfigured: client.configured,
            adminConfigured: admin.configured,
            databaseIdConfigured: admin.databaseIdConfigured,
            databaseIdSource: admin.databaseIdSource,
            usesPreviewDatabaseFallback:
              client.usingPreviewFallback || admin.usesPreviewDatabaseFallback,
            firestoreReachable: firestoreError ? false : admin.configured ? true : null,
            error: client.error || admin.error || firestoreError || null,
          },
        };

        return new Response(JSON.stringify(payload), {
          status: healthy ? 200 : 503,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
