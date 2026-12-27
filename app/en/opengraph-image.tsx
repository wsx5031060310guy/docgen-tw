import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { SHARE_IMAGE_ALT, SHARE_IMAGE_SIZE, ShareCard } from "@/lib/share-image";

export const alt = SHARE_IMAGE_ALT.en;
export const size = SHARE_IMAGE_SIZE;
export const contentType = "image/png";

export default async function OpengraphImageEn() {
  const font = await readFile(path.join(process.cwd(), "lib/pdf/fonts/NotoSerifTC.ttf"));
  return new ImageResponse(
    (
      <ShareCard
        headline={["Trustworthy contracts", "in 3 minutes, with", "full legal citations."]}
        note="Taiwan-law contracts · auto-drafted + e-signed"
      />
    ),
    { ...size, fonts: [{ name: "NotoSerifTC", data: font }] },
  );
}
