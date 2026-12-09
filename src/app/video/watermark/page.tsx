import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoWatermark";

export const metadata = toolMetadata("video-watermark");

export default function Page() {
  return (
    <ToolPage id="video-watermark">
      <Tool />
    </ToolPage>
  );
}
