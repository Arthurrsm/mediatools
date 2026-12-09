import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/subtitles/SubtitleExtract";

export const metadata = toolMetadata("subtitles-extract");

export default function Page() {
  return (
    <ToolPage id="subtitles-extract">
      <Tool />
    </ToolPage>
  );
}
