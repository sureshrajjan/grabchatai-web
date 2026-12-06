"use client";

import Link from "next/link";
import { Avatar } from "@/components/auth/AccountMenu";
import { useSelectedPlan } from "./PlanSelection";
import { signInUrl, useAccount } from "@/lib/useAccount";

/** Shows who is signed in above the plans, or a sign-in prompt. */
export function PricingAccountBar({ trialDays }: { trialDays?: number }) {
  const { status, user } = useAccount();
  const selected = useSelectedPlan();
  const next = selected ? `/pricing?plan=${selected}` : "/pricing";
  if (status === "loading") return <div className="mb-6 h-[46px]" aria-hidden="true" />;

  return (
    <div className="mx-auto mb-6 flex min-h-[46px] max-w-xl items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-surface px-3 py-1.5 text-sm">
      {user ? (
        <>
          <span className="flex min-w-0 items-center gap-3">
            <Avatar user={user} size={28} />
            <span className="min-w-0 truncate">
              <span className="font-semibold text-slate-900">{user.name}</span>
              <span className="text-xs text-slate-500"> · {user.email}</span>
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
            {trialDays ? `Signed in · start your ${trialDays}-day free trial` : "Signed in · choose a plan"}
          </span>
        </>
      ) : (
        <>
          <span className="text-slate-600">
            {trialDays
              ? `Sign in or create an account to try Pro free for ${trialDays} days.`
              : "Sign in or create an account to upgrade to Pro."}
          </span>
          <Link
            href={signInUrl(next)}
            className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-300 px-3 py-1.5 font-semibold text-slate-900 hover:bg-slate-50"
          >
            Sign in
          </Link>
        </>
      )}
    </div>
  );
}
