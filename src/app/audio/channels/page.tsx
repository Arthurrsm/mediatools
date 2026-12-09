import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/AudioChannels";

export const metadata = toolMetadata("audio-channels");

export default function Page() {
  return (
    <ToolPage id="audio-channels">
      <Tool />
    </ToolPage>
  );
}
