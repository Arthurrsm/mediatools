import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/AudioCompressor";

export const metadata = toolMetadata("audio-compressor");

export default function Page() {
  return (
    <ToolPage id="audio-compressor">
      <Tool />
    </ToolPage>
  );
}
