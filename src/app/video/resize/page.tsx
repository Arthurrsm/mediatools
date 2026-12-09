import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoResize";

export const metadata = toolMetadata("video-resize");

export default function Page() {
  return (
    <ToolPage id="video-resize">
      <Tool />
    </ToolPage>
  );
}
