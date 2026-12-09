import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/RemoveAudio";

export const metadata = toolMetadata("video-remove-audio");

export default function Page() {
  return (
    <ToolPage id="video-remove-audio">
      <Tool />
    </ToolPage>
  );
}
