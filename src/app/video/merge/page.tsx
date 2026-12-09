import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoMerge";

export const metadata = toolMetadata("video-merge");

export default function Page() {
  return (
    <ToolPage id="video-merge">
      <Tool />
    </ToolPage>
  );
}
