import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/subtitles/SubtitleEditor";

export const metadata = toolMetadata("subtitles-editor");

export default function Page() {
  return (
    <ToolPage id="subtitles-editor">
      <Tool />
    </ToolPage>
  );
}
