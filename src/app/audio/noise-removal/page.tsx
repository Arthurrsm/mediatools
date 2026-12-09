import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/audio/NoiseRemoval";

export const metadata = toolMetadata("audio-noise-removal");

export default function Page() {
  return (
    <ToolPage id="audio-noise-removal">
      <Tool />
    </ToolPage>
  );
}
