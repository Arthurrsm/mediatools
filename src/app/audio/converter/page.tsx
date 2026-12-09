import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/AudioConverter";

export const metadata = toolMetadata("audio-converter");

export default function Page() {
  return (
    <ToolPage id="audio-converter">
      <Tool />
    </ToolPage>
  );
}
