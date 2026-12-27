// Share card for LINE / Facebook / X previews, drawn by the two opengraph-image routes. Segments below
// them that set their own `openGraph` must spread SHARE_IMAGES, because Next replaces the parent's whole
// `openGraph` object, images included. The card is fixed: never pass contract data into it.
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

export const SHARE_IMAGE_ALT = {
  "zh-TW": "DocGen TW · 建立可信合約，附完整法條依據。",
  en: "DocGen TW · Trustworthy contracts in 3 minutes, with full legal citations.",
};

const image = (url: string, alt: string) => ({ images: [{ url, alt, type: "image/png", ...SHARE_IMAGE_SIZE }] });

export const SHARE_IMAGES = {
  "zh-TW": image("/opengraph-image", SHARE_IMAGE_ALT["zh-TW"]),
  en: image("/en/opengraph-image", SHARE_IMAGE_ALT.en),
};

// Same values as the tokens in app/globals.css; next/og cannot read CSS variables.
const INDIGO_800 = "#1E2A5E";
const CREAM_50 = "#FAF8F3";
const STAMP = "#C8443A";
const ZINC_900 = "#18181b";
const ZINC_600 = "#52525b";

// next/og returns 200 with an empty body when a <div> with two or more children has no `display`.
export function ShareCard({ headline, note }: { headline: string[]; note: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: "60px 80px 56px",
        background: CREAM_50,
        borderBottom: `16px solid ${INDIGO_800}`,
        fontFamily: "NotoSerifTC",
        color: ZINC_900,
      }}
    >
      <div style={{ display: "flex", alignItems: "center" }}>
        <div style={{ display: "flex", padding: 8, borderRadius: 20, background: INDIGO_800 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 80,
              height: 80,
              border: "2px solid rgba(255,255,255,.4)",
              borderRadius: 14,
              fontSize: 52,
              color: "#ffffff",
            }}
          >
            契
          </div>
        </div>
        <div style={{ display: "flex", marginLeft: 28, fontSize: 56 }}>DocGen</div>
        <div style={{ display: "flex", marginLeft: 16, fontSize: 56, color: ZINC_600 }}>TW</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 78, lineHeight: 1.2, color: INDIGO_800 }}>
        {headline.map((line) => (
          <div key={line} style={{ display: "flex" }}>
            {line}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", fontSize: 34, color: ZINC_600 }}>
        <div style={{ display: "flex", width: 8, height: 40, marginRight: 20, background: STAMP }} />
        <div style={{ display: "flex" }}>{note}</div>
      </div>
    </div>
  );
}
