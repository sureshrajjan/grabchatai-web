# GrabChatAI website

Marketing site + Paddle checkout for the GrabChatAI Chrome extension. Next.js 16 (App Router), React 19, Tailwind CSS 4.

## Local development

```bash
cp .env.example .env.local   # fill in Paddle sandbox keys + price IDs
npm install
npm run dev
```

## Project structure

- `src/lib/site.ts`: brand, emails, legal entity/address, Chrome Web Store URL, **plans and prices**, nav links
- `src/lib/tools.ts`: list of free online tools
- `src/content/`: FAQ (`faq.tsx`), docs (`docs.tsx`) and per-platform page copy (`platforms.ts`)
- `src/components/ui/`: hand-written primitives (Container, Section, Button, Accordion, icons…). No UI library.
- `src/components/layout/`: header, footer, mobile menu, docs and legal shells
- `src/components/marketing/`: install button, platform strip, feature rows, pricing, CTA, checkout button
- `src/components/mocks/`: HTML illustrations of the extension. Replace with real screenshots.
- `src/components/tools/`: Markdown to PDF / Word converter (runs entirely in the browser)

Pages: `/`, `/pricing`, `/faq`, `/docs`, `/docs/[slug]`, `/features/[slug]` (ChatGPT, Gemini, Claude, Grok), `/tools`,
`/tools/markdown-to-pdf`, `/tools/markdown-to-word`, `/about`, `/contact`, `/terms`, `/privacy`, `/privacy/extension`,
`/refund-policy`, `/checkout/success`.

## Paddle setup

Paddle is the Merchant of Record. Start in a sandbox account (sandbox-vendors.paddle.com), then repeat in the live account.

1. **Catalog → Products**: create one product "GrabChatAI Pro" with two recurring prices, monthly and yearly, matching `site.ts`.
   Put the `pri_…` IDs in `PADDLE_PRICE_ID_MONTHLY` / `PADDLE_PRICE_ID_YEARLY`.
   *Free trial (optional):* add two more prices with the same amounts and set **Trial period** to 7 days on each
   (payment method required). Put their IDs in `PADDLE_PRICE_ID_MONTHLY_TRIAL` / `PADDLE_PRICE_ID_YEARLY_TRIAL`. Checkout
   uses the trial price for a customer's first subscription; returning customers get the normal price. A plan whose
   trial ID is empty has no trial.
2. **Developer tools → Authentication**: create an API key (`PADDLE_API_KEY`, needs read/write on customers, transactions,
   subscriptions, customer portal sessions) and a client-side token (`NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`).
3. **Checkout → Checkout settings**: set the *default payment link* to `https://www.grabchatai.com/pricing`. Paddle needs it to
   create transactions; the pricing page loads Paddle.js, which opens any `?_ptxn=` link. Approve the domain under
   *Checkout → Website approval* (Paddle reviews the pricing, terms, privacy and refund pages, all linked from the footer).
4. **Developer tools → Notifications**: add a destination `https://www.grabchatai.com/api/webhooks/paddle` with the
   `subscription.*` and `adjustment.*` events, and copy its secret key into `PADDLE_WEBHOOK_SECRET`.
5. Going live: switch every `PADDLE_*` value to the live account's key, token, secret and price IDs. Sandbox vs
   production follows the keys (`pdl_live_…`, `live_…`), so there is no separate environment setting.

How it fits together: `POST /api/checkout` creates a Paddle transaction with `custom_data.clerk_user_id`, the Pro button
opens it in Paddle's overlay checkout, and Paddle redirects to `/checkout/success`. The webhook copies each subscription onto
the Clerk user (`privateMetadata.paddle`), and `/api/entitlement` re-reads Paddle at most once a day. A full refund or
chargeback removes Pro. *Account & billing* cancels or resumes through the API and opens Paddle's customer portal for
invoices and payment methods.

## Sign-in (Clerk)

Sign-in and sign-up use [Clerk](https://dashboard.clerk.com) with Google as the social provider. The Clerk pieces are:
`src/proxy.ts` (`clerkMiddleware`), `<ClerkProvider>` in `src/app/layout.tsx`, the pages
`src/app/signin/[[...signin]]` and `src/app/signup/[[...signup]]`, and `currentUser()` in `/api/checkout`.

1. Clerk dashboard → your app → **API keys**: copy `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` into `.env.local`.
2. **SSO connections** → Google. For production, use your own Google OAuth client and add Clerk's
   *Authorized redirect URI* (shown in Clerk) in Google Cloud Console.
3. **Paths**: sign-in URL `/signin`, sign-up URL `/signup` (also set in code). After sign-in/up users land on `/pricing`.
4. Production: add the domain in Clerk (Domains) and use the `pk_live_` / `sk_live_` keys in Vercel.

Theme: Clerk's card uses the site's CSS variables (`src/components/auth/clerkAppearance.ts`), so it follows light/dark mode.

Flow: Sign in (`/signin` or `/signup`, via Clerk) → Google → back to `/pricing` → **Get Pro Yearly / Monthly** →
`POST /api/checkout` creates a Paddle transaction for the signed-in email → Paddle overlay checkout →
`/checkout/success`. Pro buttons send signed-out visitors to sign in first.

## Theme

Light/dark tokens live in `src/app/globals.css` (`:root` and `[data-theme="dark"]`). The `slate`, `brand` and `emerald`
palettes are CSS variables, so existing utilities switch automatically. `neutral` stays fixed for always-dark areas
(footer, hub). The toggle is `src/components/layout/ThemeToggle.tsx`. The site opens in light mode; dark mode is used only after a visitor picks it (saved in localStorage).

## Deploy to Vercel

1. Push this folder to a GitHub repo and import it in Vercel (framework is detected automatically).
2. Add every variable from `.env.example` under Project → Settings → Environment Variables.
3. Add the domain `grabchatai.com` under Project → Settings → Domains and update DNS at your registrar as Vercel instructs.
