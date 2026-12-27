import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { SHARE_IMAGE_ALT, SHARE_IMAGE_SIZE, ShareCard } from "@/lib/share-image";

export const alt = SHARE_IMAGE_ALT["zh-TW"];
export const size = SHARE_IMAGE_SIZE;
export const contentType = "image/png";

export default async function OpengraphImage() {
  const font = await readFile(path.join(process.cwd(), "lib/pdf/fonts/NotoSerifTC.ttf"));
  return new ImageResponse(
    (
      <ShareCard
        headline={["建立可信合約，", "附完整法條依據。"]}
        note="完成後可送交雙方電子簽署，留存 IP、時間戳與簽名雜湊。"
      />
    ),
    { ...size, fonts: [{ name: "NotoSerifTC", data: font }] },
  );
}
