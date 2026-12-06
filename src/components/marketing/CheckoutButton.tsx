"use client";

import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui";
import type { PlanId } from "@/lib/site";
import { loadPaddle, onPaddleEvent } from "@/lib/paddleClient";
import { signInUrl, useAccount } from "@/lib/useAccount";

/**
 * Pro plan button. Signed out → Clerk sign-in (returns to /pricing).
 * Signed in → creates a Paddle transaction and opens it in Paddle's overlay checkout.
 * When the plan has a free trial (`trialDays`), the button offers it and states what
 * is charged after it (`renewsAt`, e.g. "$4.99/month").
 */
export function CheckoutButton({
  plan,
  label,
  renewsAt,
  trialDays,
  variant = "primary",
}: {
  plan: Exclude<PlanId, "free">;
  label: string;
  renewsAt: string;
  trialDays?: number;
  variant?: "primary" | "dark";
}) {
  const { status } = useAccount();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load Paddle.js early (also opens a checkout from a ?_ptxn= link), and
  // re-enable the button when the overlay is closed without paying.
  useEffect(() => {
    void loadPaddle();
    return onPaddleEvent((event) => {
      if (event.name === "checkout.closed") setLoading(false);
    });
  }, []);

  async function start() {
    if (status !== "authenticated") {
      window.location.href = signInUrl("/pricing");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const data = (await res.json()) as { transactionId?: string; error?: string; code?: string };
      if (res.status === 401) {
        window.location.href = signInUrl("/pricing");
        return;
      }
      if (!res.ok || !data.transactionId) throw new Error(data.error ?? "Unable to start checkout.");
      const paddle = await loadPaddle();
      if (!paddle) throw new Error("Checkout couldn't load. Please disable ad blockers for this site and try again.");
      paddle.Checkout.open({
        transactionId: data.transactionId,
        settings: {
          successUrl: `${window.location.origin}/checkout/success`,
          // Match the site's light/dark toggle so Paddle uses the matching dashboard styling.
          theme: document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start checkout.");
      setLoading(false);
    }
  }

  const text = loading
    ? "Opening checkout…"
    : status === "unauthenticated"
      ? trialDays
        ? "Sign in to start free trial"
        : "Sign in to upgrade"
      : trialDays
        ? `Start ${trialDays}-day free trial`
        : label;

  return (
    <div>
      <button
        type="button"
        onClick={start}
        disabled={loading || status === "loading"}
        className={buttonClass(variant, "md", "w-full")}
      >
        {loading && (
          <svg viewBox="0 0 24 24" className="h-4 w-4 animate-spin" aria-hidden="true">
            <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="3" strokeOpacity="0.25" />
            <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
        )}
        {text}
      </button>
      {trialDays && (
        <p className="mt-2 text-center text-xs text-slate-500">
          Free for {trialDays} days, then {renewsAt}. Cancel anytime before the trial ends and you won&apos;t be charged.
        </p>
      )}
      {error && (
        <p className="mt-2 text-center text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
