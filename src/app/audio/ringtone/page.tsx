import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/AudioTrimTool";

export const metadata = toolMetadata("audio-ringtone");

export default function Page() {
  return (
    <ToolPage id="audio-ringtone">
      <Tool variant="ringtone" />
    </ToolPage>
  );
}
