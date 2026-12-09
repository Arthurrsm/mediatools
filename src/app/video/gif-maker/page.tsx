import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/GifTool";

export const metadata = toolMetadata("gif-maker");

export default function Page() {
  return (
    <ToolPage id="gif-maker">
      <Tool variant="segment" />
    </ToolPage>
  );
}
