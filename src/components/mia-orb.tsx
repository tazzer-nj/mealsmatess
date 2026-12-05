import { ChefMascot } from "@/components/chef-mascot";
import type { MiaMood } from "@/lib/mia-companion";
import { cn } from "@/lib/utils";

/**
 * Mia's visual signature: a soft, slowly rotating periwinkle orb with the
 * existing mascot at its centre. Keeps Mia recognisable without a large
 * illustration dominating the chat.
 */
export function MiaOrb({
  mood,
  className,
  animate = true,
  mascotClassName,
}: {
  mood?: MiaMood;
  className?: string;
  animate?: boolean;
  mascotClassName?: string;
}) {
  return (
    <div
      className={cn("relative flex shrink-0 items-center justify-center rounded-full", className)}
      aria-hidden={mood ? undefined : true}
    >
      <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_20%,var(--periwinkle-soft),transparent_62%),radial-gradient(circle_at_72%_78%,var(--accent),transparent_58%)]" />
      <span className="absolute inset-[7%] rounded-full border border-white/70 bg-card/85 shadow-[0_18px_50px_-28px_var(--periwinkle)] backdrop-blur-sm" />
      <span className="mia-orb-ring absolute inset-[15%] rounded-full opacity-80" />
      <ChefMascot
        mood={mood}
        animate={animate}
        className={cn("relative z-10 h-[58%] w-[58%]", mascotClassName)}
      />
    </div>
  );
}
