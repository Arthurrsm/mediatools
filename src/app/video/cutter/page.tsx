import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoCutter";

export const metadata = toolMetadata("video-cutter");

export default function Page() {
  return (
    <ToolPage id="video-cutter">
      <Tool />
    </ToolPage>
  );
}
