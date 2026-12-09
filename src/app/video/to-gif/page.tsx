import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/GifTool";

export const metadata = toolMetadata("video-to-gif");

export default function Page() {
  return (
    <ToolPage id="video-to-gif">
      <Tool variant="convert" />
    </ToolPage>
  );
}
