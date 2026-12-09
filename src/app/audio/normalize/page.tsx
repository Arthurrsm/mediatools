import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/AudioNormalize";

export const metadata = toolMetadata("audio-normalize");

export default function Page() {
  return (
    <ToolPage id="audio-normalize">
      <Tool />
    </ToolPage>
  );
}
