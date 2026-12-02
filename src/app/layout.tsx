import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { site } from "@/lib/site";
import { themeScript } from "@/components/layout/ThemeToggle";
import { ClerkProvider } from "@clerk/nextjs";
import { clerkAppearance } from "@/components/auth/clerkAppearance";
import { JsonLd, siteJsonLd } from "@/components/seo/JsonLd";

const GTM_ID = "GTM-K8GNCNCQ";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name} — Export ChatGPT, Gemini, Claude & Grok chats to PDF`,
    template: `%s | ${site.name}`,
  },
  description: site.description,
  keywords: [
    "ChatGPT to PDF",
    "export ChatGPT",
    "Gemini to PDF",
    "Claude export",
    "Grok export",
    "AI chat exporter",
    "ChatGPT to Notion",
    "ChatGPT folders",
    "prompt library",
  ],
  openGraph: {
    title: `${site.name} — Export & organize your AI chats`,
    description: site.description,
    siteName: site.name,
    type: "website",
    locale: "en_US",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  twitter: { card: "summary_large_image", title: site.name, description: site.description },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* Google Tag Manager */}
        <Script
          id="gtm-loader"
          strategy="afterInteractive"
          src={`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`}
        />
        <Script id="gtm-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`}
        </Script>
      </head>
      <body className="flex min-h-full flex-col">
        <JsonLd data={siteJsonLd} />
        <noscript>
          <iframe
            src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>
        <ClerkProvider
          appearance={clerkAppearance}
          signInUrl="/signin"
          signUpUrl="/signup"
          signInFallbackRedirectUrl="/pricing"
          signUpFallbackRedirectUrl="/pricing"
          afterSignOutUrl="/"
        >
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </ClerkProvider>
      </body>
    </html>
  );
}
