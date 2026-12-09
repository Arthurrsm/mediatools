import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoSplit";

export const metadata = toolMetadata("video-split");

export default function Page() {
  return (
    <ToolPage id="video-split">
      <Tool />
    </ToolPage>
  );
}
