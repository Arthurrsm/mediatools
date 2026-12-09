import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/link/LinkTool";

export const metadata = toolMetadata("link-cutter");

export default function Page() {
  return (
    <ToolPage id="link-cutter">
      <Tool variant="cut" />
    </ToolPage>
  );
}
