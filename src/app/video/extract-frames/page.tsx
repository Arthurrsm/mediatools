import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/ExtractFrames";

export const metadata = toolMetadata("video-extract-frames");

export default function Page() {
  return (
    <ToolPage id="video-extract-frames">
      <Tool />
    </ToolPage>
  );
}
