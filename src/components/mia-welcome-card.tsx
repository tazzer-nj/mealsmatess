import { ChefMascot } from "@/components/chef-mascot";
import type { MiaMood } from "@/lib/mia-companion";

export function MiaWelcomeCard({ mood }: { mood?: MiaMood }) {
  return (
    <section className="overflow-hidden rounded-[2rem] border border-border bg-card px-5 py-7 text-center shadow-sm">
      <div className="relative mx-auto flex h-28 w-28 items-center justify-center rounded-full border border-border bg-secondary/70">
        <span
          className="absolute inset-3 rounded-full border border-primary/15"
          aria-hidden="true"
        />
        <ChefMascot mood={mood} animate className="relative h-20 w-20" />
      </div>
      <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
        Your kitchen companion
      </p>
      <h1 className="mt-1.5 font-display text-3xl">Hi, I&apos;m Mia.</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        Tell me what&apos;s in your kitchen, what you&apos;re craving, or how much time you have.
        I&apos;ll turn it into a meal that works.
      </p>
    </section>
  );
}
