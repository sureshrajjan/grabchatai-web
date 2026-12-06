"use client";

import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui";
import type { PlanId } from "@/lib/site";
import { loadPaddle, onPaddleEvent } from "@/lib/paddleClient";
import { signInUrl, useAccount } from "@/lib/useAccount";
import { useInitialPlan, useSelectedPlan } from "./PlanSelection";

/**
 * Pro plan button. Signed out → Clerk sign-in (returns to /pricing).
 * Signed in → creates a Paddle transaction and opens it in Paddle's overlay checkout.
 * When the plan has a free trial (`trialDays`), the button offers it and states what
 * is charged after it (`renewsAt`, e.g. "$4.99/month").
 * When the URL selects this plan (/pricing?plan=…) its card is scrolled into view. Sign-in
 * returns to /pricing?plan=…&checkout=1, which opens this plan's checkout once signed in.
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
  const selected = useSelectedPlan() === plan;
  const openedWith = useInitialPlan() === plan;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const scrolled = useRef(false);
  const autoStarted = useRef(false);
  const returnUrl = `/pricing?plan=${plan}&checkout=1`;

  // Load Paddle.js early (also opens a checkout from a ?_ptxn= link), and
  // re-enable the button when the overlay is closed without paying.
  useEffect(() => {
    void loadPaddle();
    return onPaddleEvent((event) => {
      if (event.name === "checkout.closed") setLoading(false);
    });
  }, []);

  // Page opened with this plan (?plan=): bring its card into view if it is off screen
  // (e.g. on phones). Not on a click. The card's border shows the selection.
  useEffect(() => {
    if (!openedWith || scrolled.current || !buttonRef.current) return;
    scrolled.current = true;
    const card = buttonRef.current.closest("[id^=plan-]") ?? buttonRef.current;
    const rect = card.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) card.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [openedWith]);

  // Back from sign-in with ?checkout=1: open this plan's checkout once, then drop the flag
  // so a reload doesn't reopen it.
  useEffect(() => {
    if (!selected || status !== "authenticated" || autoStarted.current) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") !== "1") return;
    autoStarted.current = true;
    url.searchParams.delete("checkout");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, status]);

  async function start() {
    if (status !== "authenticated") {
      window.location.href = signInUrl(returnUrl);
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
        window.location.href = signInUrl(returnUrl);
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
        ref={buttonRef}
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
