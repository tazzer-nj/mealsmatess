import { toast } from "sonner";

/** Explain a premium-only write before it hits Firestore and fails with a rule error. */
export function showPremiumRequiredToast(feature: string, onViewPlans: () => void): void {
  toast.message(`${feature} is a Premium feature`, {
    description: "Start your 7-day free trial to save recipes, pantry items and meal plans.",
    action: { label: "View plans", onClick: onViewPlans },
  });
}
