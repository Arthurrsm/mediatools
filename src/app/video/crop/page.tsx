import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoCrop";

export const metadata = toolMetadata("video-crop");

export default function Page() {
  return (
    <ToolPage id="video-crop">
      <Tool />
    </ToolPage>
  );
}
