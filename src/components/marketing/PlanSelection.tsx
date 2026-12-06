"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { cx } from "@/components/ui";
import type { PlanId } from "@/lib/site";

type PaidPlan = Exclude<PlanId, "free">;

type Selection = {
  /** The selected Pro plan (from ?plan=, or the box the visitor clicked). */
  selected?: PaidPlan;
  /** The plan the page was opened with (?plan=), used to scroll to it once. */
  initial?: PaidPlan;
};

const SelectedPlan = createContext<Selection>({});

const asPlan = (v: string | null): PaidPlan | undefined => (v === "pro_monthly" || v === "pro_yearly" ? v : undefined);

export function useSelectedPlan() {
  return useContext(SelectedPlan).selected;
}

export function useInitialPlan() {
  return useContext(SelectedPlan).initial;
}

/** Selects a plan by writing ?plan= to the URL (no reload); useSearchParams picks it up. */
function selectPlan(plan: PaidPlan) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("plan") === plan) return;
  url.searchParams.set("plan", plan);
  url.searchParams.delete("checkout");
  // Pass null state (as Next.js documents) so the router syncs useSearchParams.
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

/**
 * Reads ?plan= and shares it with the plan cards below. Uses useSearchParams, so
 * render it inside <Suspense> (the static fallback shows the cards unselected).
 */
export function PlanSelectionProvider({ children }: { children: ReactNode }) {
  const selected = asPlan(useSearchParams().get("plan"));
  const [initial] = useState(selected);
  return <SelectedPlan.Provider value={{ selected, initial }}>{children}</SelectedPlan.Provider>;
}

const base = "relative flex cursor-pointer flex-col rounded-3xl border bg-surface p-7 scroll-mt-24 transition";
const highlight = "border-brand-500 shadow-xl shadow-brand-600/10 ring-1 ring-brand-500";

/**
 * A Pro plan box. Clicking it selects it; the selected box gets the orange border
 * (Pro Yearly when nothing is selected).
 */
export function PlanCard({ plan, isDefault, children }: { plan: PaidPlan; isDefault?: boolean; children: ReactNode }) {
  const selected = useSelectedPlan();
  const on = selected ? selected === plan : !!isDefault;
  return (
    <div
      id={`plan-${plan}`}
      onClick={() => selectPlan(plan)}
      className={cx(base, on ? highlight : "border-slate-200 hover:border-slate-300")}
    >
      {children}
    </div>
  );
}
