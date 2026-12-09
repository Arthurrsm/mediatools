import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/media/MediaAnalyzer";

export const metadata = toolMetadata("media-analyzer");

export default function Page() {
  return (
    <ToolPage id="media-analyzer">
      <Tool />
    </ToolPage>
  );
}
