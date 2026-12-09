import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoSpeed";

export const metadata = toolMetadata("video-speed");

export default function Page() {
  return (
    <ToolPage id="video-speed">
      <Tool />
    </ToolPage>
  );
}
