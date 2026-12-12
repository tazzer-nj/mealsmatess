import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { authenticateApiRequest } from "@/server/authenticated-api";
import { firebaseAdmin, firebaseUserDb } from "@/server/firebase-admin";

const PUBLIC_READ_TABLES = new Set([
  "recipes",
  "restaurants",
  "restaurant_locations",
  "menu_items",
  "restaurant_promotions",
  "announcements",
  "ad_placements",
]);

const FilterSchema = z.object({
  field: z.string().trim().min(1).max(80),
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "in", "is", "ilike", "like"]),
  value: z.unknown(),
});

const RequestSchema = z.object({
  table: z.string().trim().min(1).max(80),
  action: z.enum(["select", "insert", "update", "upsert", "delete", "deleteById", "updateById"]),
  filters: z.array(FilterSchema).max(20).default([]),
  orders: z
    .array(z.object({ field: z.string().trim().min(1).max(80), ascending: z.boolean() }))
    .max(8)
    .default([]),
  limit: z.number().int().min(0).max(10_000).optional(),
  range: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
  columns: z.string().max(2000).default("*"),
  selected: z.boolean().default(false),
  count: z.boolean().default(false),
  head: z.boolean().default(false),
  single: z.enum(["single", "maybeSingle"]).nullable().default(null),
  values: z
    .union([z.record(z.string(), z.unknown()), z.array(z.record(z.string(), z.unknown()))])
    .optional(),
  targetId: z.string().trim().min(1).max(200).optional(),
  conflictFields: z.array(z.string().trim().min(1).max(80)).max(5).optional(),
});

export const Route = createFileRoute("/api/data")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let input: z.infer<typeof RequestSchema>;
        try {
          input = RequestSchema.parse(await request.json());
        } catch {
          return Response.json({ error: "Invalid data request." }, { status: 400 });
        }

        const auth = await authenticateApiRequest(request, { allowFreeTier: true });
        const anonymousPublicRead =
          "response" in auth && input.action === "select" && PUBLIC_READ_TABLES.has(input.table);
        if ("response" in auth && !anonymousPublicRead) return auth.response;

        try {
          const db =
            "response" in auth
              ? firebaseAdmin
              : firebaseUserDb(auth.user.userId, {
                  verifiedPremium: auth.user.isPremium,
                  enforcePremium: false,
                });
          let query: any = db.from(input.table);
          if (input.action === "insert") query = query.insert(input.values ?? {});
          else if (input.action === "upsert")
            query = query.upsert(input.values ?? {}, {
              onConflict: (input.conflictFields ?? ["id"]).join(","),
            });
          else if (input.action === "update") query = query.update(input.values ?? {});
          else if (input.action === "delete") query = query.delete();
          else if (input.action === "deleteById") query = query.delete().eq("id", input.targetId);
          else if (input.action === "updateById")
            query = query.update(input.values ?? {}).eq("id", input.targetId);
          else
            query = query.select(input.columns, {
              ...(input.count ? { count: "exact" } : {}),
              ...(input.head ? { head: true } : {}),
            });

          if (input.selected && input.action !== "select") {
            query = query.select(input.columns, {
              ...(input.count ? { count: "exact" } : {}),
              ...(input.head ? { head: true } : {}),
            });
          }
          if (input.action !== "insert" && input.action !== "upsert") {
            for (const filter of input.filters) {
              query = query[filter.op](filter.field, filter.value);
            }
          }
          for (const order of input.orders) {
            query = query.order(order.field, { ascending: order.ascending });
          }
          if (input.range) query = query.range(input.range[0], input.range[1]);
          if (input.limit != null) query = query.limit(input.limit);

          const result =
            input.single === "single"
              ? await query.single()
              : input.single === "maybeSingle"
                ? await query.maybeSingle()
                : await query;

          if (result?.error) {
            return Response.json({ data: null, error: result.error.message, count: null });
          }
          return Response.json({
            data: result?.data ?? null,
            count: result?.count ?? null,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "The database request could not be completed.";
          return Response.json({ data: null, error: message, count: null });
        }
      },
    },
  },
});
