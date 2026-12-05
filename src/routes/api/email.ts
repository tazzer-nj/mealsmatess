import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { sendTransactionalEmail } from "@/lib/email.server";
import { authenticateApiRequest } from "@/server/authenticated-api";
import { enforceRateLimit } from "@/lib/security.server";

const SUPPORT_EMAIL = "support@mealsmates.site";

const EmailSchema = z
  .object({
    to: z.string().trim().email().max(254),
    subject: z.string().trim().min(1).max(160),
    html: z.string().max(50_000).optional(),
    text: z.string().max(20_000).optional(),
  })
  .refine((value) => Boolean(value.html?.trim() || value.text?.trim()), {
    message: "Provide html or text content.",
  });

function canSendTo(recipient: string, userEmail: string | null | undefined) {
  const normalized = recipient.trim().toLowerCase();
  if (normalized === SUPPORT_EMAIL) return true;
  return Boolean(userEmail && normalized === userEmail.trim().toLowerCase());
}

export const Route = createFileRoute("/api/email")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authenticateApiRequest(request, { allowFreeTier: true });
        if ("response" in auth) return auth.response;

        try {
          await enforceRateLimit("email_send", auth.user.userId, 5);
        } catch (error) {
          if (error instanceof Response) return error;
          throw error;
        }

        let input: z.infer<typeof EmailSchema>;
        try {
          const raw = await request.text();
          if (raw.length > 80_000) {
            return Response.json({ error: "Request is too large." }, { status: 413 });
          }
          input = EmailSchema.parse(JSON.parse(raw));
        } catch {
          return Response.json({ error: "Provide a valid email payload." }, { status: 400 });
        }

        if (!canSendTo(input.to, auth.user.email)) {
          return Response.json(
            { error: "This endpoint can only send to your account email or support." },
            { status: 403 },
          );
        }

        const result = await sendTransactionalEmail({
          to: input.to.trim(),
          subject: input.subject,
          html: input.html,
          text: input.text,
        });

        if (!result.ok) {
          console.error("[Email API] Send failed", result.error);
          return Response.json({ error: "Could not send the email right now." }, { status: 502 });
        }

        return Response.json({ success: true, id: result.id });
      },
    },
  },
});
