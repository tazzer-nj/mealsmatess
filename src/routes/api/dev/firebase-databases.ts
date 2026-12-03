import { createFileRoute } from "@tanstack/react-router";
import { json } from "@tanstack/react-start";
import { GoogleAuth } from "google-auth-library";

export const Route = createFileRoute("/api/dev/firebase-databases")({
  server: {
    handlers: {
      GET: async () => {
        const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"]?.trim();
        if (!raw) return json({ error: "FIREBASE_SERVICE_ACCOUNT_JSON missing" }, { status: 503 });
        try {
          const credentials = JSON.parse(raw) as { project_id?: string };
          const auth = new GoogleAuth({
            credentials,
            scopes: ["https://www.googleapis.com/auth/cloud-platform"],
          });
          const client = await auth.getClient();
          const token = await client.getAccessToken();
          const projectId = credentials.project_id;
          const res = await fetch(
            `https://firestore.googleapis.com/v1/projects/${projectId}/databases`,
            { headers: { Authorization: `Bearer ${token.token}` } },
          );
          const body = await res.text();
          return json({ projectId, status: res.status, body: body.slice(0, 4000) });
        } catch (error) {
          return json(
            { error: error instanceof Error ? error.message : String(error) },
            { status: 500 },
          );
        }
      },
    },
  },
});
