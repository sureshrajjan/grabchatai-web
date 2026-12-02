import { ImageResponse } from "next/og";
import { site } from "@/lib/site";

export const alt = `${site.name} — Export ChatGPT, Gemini, Claude & Grok chats to PDF, Word and Notion`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          background: "linear-gradient(135deg, #ffffff 0%, #fff1eb 100%)",
          color: "#0f172a",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <svg width="96" height="96" viewBox="0 0 32 32">
            <path
              d="M9 3h14a7 7 0 0 1 7 7v7a7 7 0 0 1-7 7H13.5l-6.2 5.3c-.6.5-1.5 0-1.4-.8L6.6 23.4A7 7 0 0 1 2 17v-7a7 7 0 0 1 7-7z"
              fill="#ff6b3f"
            />
            <path
              d="M16 8.5v9.5M11.6 13.6 16 18l4.4-4.4"
              fill="none"
              stroke="#fff"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div style={{ fontSize: 64, fontWeight: 700 }}>{site.name}</div>
        </div>
        <div style={{ marginTop: 48, fontSize: 60, fontWeight: 700, lineHeight: 1.15, maxWidth: 1000 }}>
          Export your AI chats to PDF, Word, Markdown & Notion
        </div>
        <div style={{ marginTop: 32, fontSize: 32, color: "#475569" }}>
          ChatGPT · Gemini · Claude · Grok — free Chrome extension
        </div>
      </div>
    ),
    size,
  );
}
