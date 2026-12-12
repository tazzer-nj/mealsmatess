import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listRestaurantOrders } from "@/lib/restaurants.functions";
import { auth } from "@/lib/firebase";
import { firebaseData } from "@/lib/firebase-data";

type RealtimeRow = Record<string, any> & { id: string };
type Filter = { field: string; value: unknown };

const POLL_MS = 5_000;

function watchTable(
  table: string,
  filters: Filter[],
  onChange: (rows: RealtimeRow[]) => void,
  intervalMs = POLL_MS,
) {
  let cancelled = false;
  const tick = async () => {
    if (cancelled) return;
    try {
      let builder = firebaseData.from(table).select("*");
      for (const filter of filters) builder = builder.eq(filter.field, filter.value);
      const { data } = await builder;
      if (!cancelled && Array.isArray(data)) onChange(data as RealtimeRow[]);
    } catch (error) {
      console.error(`[neon realtime] ${table}`, error);
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  return () => {
    cancelled = true;
    clearInterval(timer);
  };
}

export function useRestaurantRealtime(restaurantId: string | undefined, slug?: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!restaurantId) return;
    const invalidateMenu = () => {
      void queryClient.invalidateQueries({ queryKey: ["restaurant-menu", restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ["marketplace-feed"] });
    };
    const unsubscribers = [
      watchTable("restaurants", [{ field: "id", value: restaurantId }], () => {
        if (slug) void queryClient.invalidateQueries({ queryKey: ["restaurant", slug] });
        void queryClient.invalidateQueries({ queryKey: ["restaurants", "approved"] });
        void queryClient.invalidateQueries({ queryKey: ["marketplace-feed"] });
      }),
      watchTable(
        "menu_items",
        [
          { field: "restaurant_id", value: restaurantId },
          { field: "is_hidden", value: false },
        ],
        invalidateMenu,
      ),
      watchTable(
        "restaurant_promotions",
        [
          { field: "restaurant_id", value: restaurantId },
          { field: "is_active", value: true },
        ],
        () => {
          void queryClient.invalidateQueries({ queryKey: ["restaurant-promotions", restaurantId] });
          void queryClient.invalidateQueries({ queryKey: ["marketplace-feed"] });
        },
      ),
      watchTable("restaurant_locations", [{ field: "restaurant_id", value: restaurantId }], () => {
        void queryClient.invalidateQueries({ queryKey: ["restaurant-branches", restaurantId] });
      }),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [restaurantId, slug, queryClient]);
}

export function useMarketplaceRealtime(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    const unsubscribers = [
      watchTable(
        "restaurants",
        [
          { field: "approval_status", value: "approved" },
          { field: "is_demo", value: false },
        ],
        () => {
          void queryClient.invalidateQueries({ queryKey: ["marketplace-feed"] });
          void queryClient.invalidateQueries({ queryKey: ["restaurants", "approved"] });
        },
      ),
      watchTable(
        "menu_items",
        [
          { field: "is_available", value: true },
          { field: "is_hidden", value: false },
        ],
        () => {
          void queryClient.invalidateQueries({ queryKey: ["marketplace-feed"] });
        },
      ),
      watchTable("restaurant_promotions", [{ field: "is_active", value: true }], () => {
        void queryClient.invalidateQueries({ queryKey: ["marketplace-feed"] });
      }),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [queryClient, enabled]);
}

export function useOrderRealtime(orderId: string | undefined, onChange?: (status: string) => void) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!orderId) return;
    return watchTable("restaurant_orders", [{ field: "id", value: orderId }], (rows) => {
      const order = rows[0];
      if (!order) return;
      void queryClient.invalidateQueries({ queryKey: ["order", orderId] });
      void queryClient.invalidateQueries({ queryKey: ["restaurant-order", orderId] });
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      if (typeof order.status === "string") onChange?.(order.status);
    });
    // The callback is intentionally excluded because callers pass inline handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, queryClient]);
}

export function usePartnerOrdersRealtime(
  restaurantId: string | undefined,
  onNewOrder?: () => void,
) {
  const queryClient = useQueryClient();
  const loadOrders = useServerFn(listRestaurantOrders);
  const previousOrderIds = useRef<Set<string> | null>(null);

  const { data: orders } = useQuery({
    queryKey: ["partner-orders-live", restaurantId],
    enabled: Boolean(restaurantId && auth.currentUser),
    queryFn: () => loadOrders({ data: { restaurantId: restaurantId!, scope: "active" } }),
    refetchInterval: 15_000,
  });

  useEffect(() => {
    if (!orders || !restaurantId) return;
    const nextIds = new Set<string>((orders as { id: string }[]).map((order) => order.id));
    const previous = previousOrderIds.current;
    if (previous) {
      const receivedNewOrder = [...nextIds].some((orderId) => !previous.has(orderId));
      if (receivedNewOrder) onNewOrder?.();
      void queryClient.invalidateQueries({ queryKey: ["partner", "orders", restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ["partner", "stats", restaurantId] });
    }
    previousOrderIds.current = nextIds;
    // The callback is intentionally excluded because callers pass inline handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, restaurantId, queryClient]);
}

export function useMyOrdersRealtime(userId: string | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId || auth.currentUser?.uid !== userId) return;
    return watchTable("restaurant_orders", [{ field: "customer_id", value: userId }], () => {
      void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["my-restaurant-orders"] });
    });
  }, [userId, queryClient]);
}
