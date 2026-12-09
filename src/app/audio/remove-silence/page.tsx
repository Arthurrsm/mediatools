import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/RemoveSilence";

export const metadata = toolMetadata("audio-remove-silence");

export default function Page() {
  return (
    <ToolPage id="audio-remove-silence">
      <Tool />
    </ToolPage>
  );
}
