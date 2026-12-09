import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/lib/firebase-auth-middleware";

const phoneSchema = z.object({
  countryCode: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{0,3}$/, "Choose a valid country code."),
  phoneNumber: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s()-]/g, ""))
    .pipe(z.string().regex(/^\d{6,15}$/, "Enter a valid phone number.")),
  marketingConsent: z.boolean().default(false),
});

export type ContactPhone = {
  countryCode: string | null;
  phoneNumber: string | null;
  marketingConsent: boolean;
  savedAt: string | null;
};

const EMPTY: ContactPhone = {
  countryCode: null,
  phoneNumber: null,
  marketingConsent: false,
  savedAt: null,
};

export const getMyPhoneNumber = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }): Promise<ContactPhone> => {
    const { data, error } = await context.firebase
      .from("profiles")
      .select("phone_country_code,phone_number,phone_marketing_consent,phone_saved_at")
      .eq("id", context.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return EMPTY;
    const row = data as Record<string, unknown>;
    return {
      countryCode: typeof row["phone_country_code"] === "string" ? row["phone_country_code"] : null,
      phoneNumber: typeof row["phone_number"] === "string" ? row["phone_number"] : null,
      marketingConsent: row["phone_marketing_consent"] === true,
      savedAt: typeof row["phone_saved_at"] === "string" ? row["phone_saved_at"] : null,
    };
  });

export const saveMyPhoneNumber = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .validator((value: unknown) => phoneSchema.parse(value))
  .handler(async ({ data, context }) => {
    const now = new Date().toISOString();
    const { error } = await context.firebase.from("profiles").upsert(
      {
        id: context.userId,
        phone_country_code: data.countryCode,
        phone_number: data.phoneNumber,
        phone_e164: `${data.countryCode}${data.phoneNumber}`,
        phone_marketing_consent: data.marketingConsent,
        phone_marketing_consent_at: data.marketingConsent ? now : null,
        phone_saved_at: now,
        updatedAt: now,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
    return {
      ok: true as const,
      countryCode: data.countryCode,
      phoneNumber: data.phoneNumber,
      marketingConsent: data.marketingConsent,
      savedAt: now,
    };
  });
