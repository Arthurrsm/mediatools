import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/ExtractAudio";

export const metadata = toolMetadata("video-extract-audio");

export default function Page() {
  return (
    <ToolPage id="video-extract-audio">
      <Tool />
    </ToolPage>
  );
}
