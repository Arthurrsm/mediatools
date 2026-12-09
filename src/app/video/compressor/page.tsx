import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoCompressor";

export const metadata = toolMetadata("video-compressor");

export default function Page() {
  return (
    <ToolPage id="video-compressor">
      <Tool />
    </ToolPage>
  );
}
