import Link from "next/link";
import { Suspense } from "react";
import { buttonClass, cx } from "@/components/ui";
import { Icon } from "@/components/ui/icons";
import { plans, site, type PlanId } from "@/lib/site";
import { CheckoutButton } from "./CheckoutButton";
import { PricingAccountBar } from "./PricingAccountBar";
import { PlanCard, PlanSelectionProvider } from "./PlanSelection";
import { getTrialPriceId } from "@/lib/paddle";

type PaidPlan = Exclude<PlanId, "free">;

function Features({ items, accent }: { items: readonly string[]; accent?: boolean }) {
  return (
    <ul className="mt-6 flex-1 space-y-3 border-t border-slate-100 pt-6 text-sm text-slate-600">
      {items.map((f) => (
        <li key={f} className="flex gap-3">
          <Icon.Check className={cx("mt-0.5 h-4 w-4 shrink-0", accent ? "text-brand-600" : "text-slate-400")} />
          {f}
        </li>
      ))}
    </ul>
  );
}

function Price({ price, period, note }: { price: string; period: string; note: string }) {
  return (
    <>
      <p className="mt-4 flex items-baseline gap-1">
        <span className="text-5xl font-bold tracking-tight text-slate-900">{price}</span>
        <span className="text-slate-500">{period}</span>
      </p>
      <p className="mt-1.5 text-xs text-slate-500">{note}</p>
    </>
  );
}

function TrialChip({ days }: { days?: number }) {
  if (!days) return null;
  return (
    <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
      <Icon.Check className="h-3.5 w-3.5" />
      {days}-day free trial
    </p>
  );
}

/**
 * Three cards — Free, Pro Yearly, Pro Monthly. /pricing?plan=pro_monthly (or pro_yearly)
 * highlights that plan and focuses its button; otherwise Pro Yearly is highlighted.
 */
export function PricingPlans() {
  const { free, pro_yearly: yearly, pro_monthly: monthly } = plans;
  // A plan offers the free trial when its trial price is configured.
  const trialDays = (plan: PaidPlan) => (getTrialPriceId(plan) ? site.trial.days : undefined);
  const anyTrial = trialDays("pro_monthly") ?? trialDays("pro_yearly");

  const content = (
    <>
      <PricingAccountBar trialDays={anyTrial} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col rounded-3xl border border-slate-200 bg-surface p-7">
          <h3 className="text-lg font-semibold text-slate-900">{free.name}</h3>
          <Price price={free.price} period={free.period} note={free.note} />
          <a href={site.chromeStoreUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("outline", "md", "mt-6 w-full")}>
            Add to Chrome
          </a>
          <Features items={free.features} />
        </div>

        <PlanCard plan="pro_yearly" isDefault>
          <span className="absolute -top-3 left-8 rounded-full bg-gradient-to-r from-brand-600 to-amber-400 px-3 py-1 text-xs font-semibold text-white">
            {yearly.badge}
          </span>
          <h3 className="text-lg font-semibold text-slate-900">{yearly.name}</h3>
          <Price price={yearly.price} period={yearly.period} note={yearly.note} />
          <TrialChip days={trialDays("pro_yearly")} />
          <div className="mt-6">
            <CheckoutButton plan="pro_yearly" label="Get Pro Yearly" renewsAt="$39.99/year" trialDays={trialDays("pro_yearly")} />
          </div>
          <Features items={yearly.features} accent />
        </PlanCard>

        <PlanCard plan="pro_monthly">
          <h3 className="text-lg font-semibold text-slate-900">{monthly.name}</h3>
          <Price price={monthly.price} period={monthly.period} note={monthly.note} />
          <TrialChip days={trialDays("pro_monthly")} />
          <div className="mt-6">
            <CheckoutButton plan="pro_monthly" label="Get Pro Monthly" renewsAt="$4.99/month" trialDays={trialDays("pro_monthly")} variant="dark" />
          </div>
          <Features items={monthly.features} accent />
        </PlanCard>
      </div>
    </>
  );

  return (
    <div>
      {/* The fallback is the same cards with nothing selected, so the page still prerenders. */}
      <Suspense fallback={content}>
        <PlanSelectionProvider>{content}</PlanSelectionProvider>
      </Suspense>

      <p className="mx-auto mt-8 max-w-2xl text-center text-xs leading-5 text-slate-500">
        Prices in USD. Taxes are calculated at checkout. Subscriptions renew automatically until cancelled. Free trials are for first-time subscribers;
        Paddle charges the plan price when the trial ends unless you cancel before then. Payments are
        processed by Paddle.com, our Merchant of Record. By upgrading you agree to our{" "}
        <Link href="/terms" className="underline hover:text-slate-700">Terms of Service</Link> and{" "}
        <Link href="/refund-policy" className="underline hover:text-slate-700">Refund Policy</Link>.
      </p>
    </div>
  );
}
