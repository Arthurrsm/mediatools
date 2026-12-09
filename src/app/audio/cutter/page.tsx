import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/AudioTrimTool";

export const metadata = toolMetadata("audio-cutter");

export default function Page() {
  return (
    <ToolPage id="audio-cutter">
      <Tool variant="cutter" />
    </ToolPage>
  );
}
