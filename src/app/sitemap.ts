import type { MetadataRoute } from "next";
import { docs } from "@/content/docs";
import { platforms, site } from "@/lib/site";
import { tools } from "@/lib/tools";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "",
    "/pricing",
    "/faq",
    "/docs",
    "/tools",
    "/about",
    "/contact",
    "/terms",
    "/privacy",
    "/privacy/extension",
    "/refund-policy",
    ...docs.map((d) => `/docs/${d.slug}`),
    ...platforms.map((p) => `/features/${p.slug}`),
    ...tools.map((t) => `/tools/${t.slug}`),
  ];
  const priority = (path: string) => {
    if (path === "") return 1;
    if (path === "/pricing" || path.startsWith("/features/") || path.startsWith("/tools")) return 0.8;
    if (path.startsWith("/docs") || path === "/faq") return 0.6;
    return 0.3;
  };
  return paths.map((path) => ({
    url: `${site.url}${path || "/"}`,
    changeFrequency: path === "" || path === "/pricing" ? "weekly" : "monthly",
    priority: priority(path),
  }));
}
