import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/VocalSeparator";

export const metadata = toolMetadata("audio-vocal-separator");

export default function Page() {
  return (
    <ToolPage id="audio-vocal-separator">
      <Tool />
    </ToolPage>
  );
}
