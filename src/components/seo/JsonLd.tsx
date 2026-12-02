import { plans, platforms, site } from "@/lib/site";

/** Renders schema.org structured data. `<` is escaped so content can't break out of the script tag. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

const orgId = `${site.url}/#organization`;

/** Site-wide: who publishes the site, and the site itself. */
export const siteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": orgId,
      name: site.name,
      url: site.url,
      logo: `${site.url}/logo-512.png`,
      email: site.supportEmail,
    },
    {
      "@type": "WebSite",
      "@id": `${site.url}/#website`,
      name: site.name,
      url: site.url,
      description: site.description,
      publisher: { "@id": orgId },
      inLanguage: "en",
    },
  ],
};

const priceOf = (s: string) => s.replace(/[^0-9.]/g, "");

/** The Chrome extension as a product, with its plans as offers. */
export const softwareJsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: site.name,
  url: site.url,
  description: site.description,
  applicationCategory: "BrowserApplication",
  operatingSystem: "Chrome, Edge, Brave, Arc",
  downloadUrl: site.chromeStoreUrl,
  image: `${site.url}/logo-512.png`,
  featureList: [
    ...platforms.map((p) => `Export ${p.name} chats to PDF, Word, Markdown, TXT and JSON`),
    "Sync chats to Notion",
    "Folders, tags and full-text search",
    "Prompt library",
  ],
  publisher: { "@id": orgId },
  offers: [
    { "@type": "Offer", name: plans.free.name, price: "0", priceCurrency: "USD" },
    { "@type": "Offer", name: plans.pro_monthly.name, price: priceOf(plans.pro_monthly.price), priceCurrency: "USD" },
    { "@type": "Offer", name: plans.pro_yearly.name, price: "39.99", priceCurrency: "USD" },
  ],
};
