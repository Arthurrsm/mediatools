import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/subtitles/SubtitleGenerator";

export const metadata = toolMetadata("subtitles-generator");

export default function Page() {
  return (
    <ToolPage id="subtitles-generator">
      <Tool />
    </ToolPage>
  );
}
