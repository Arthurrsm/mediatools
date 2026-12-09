import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/subtitles/SubtitleConverter";

export const metadata = toolMetadata("subtitles-converter");

export default function Page() {
  return (
    <ToolPage id="subtitles-converter">
      <Tool />
    </ToolPage>
  );
}
