import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/link/LinkTool";

export const metadata = toolMetadata("link-processor");

export default function Page() {
  return (
    <ToolPage id="link-processor">
      <Tool variant="process" />
    </ToolPage>
  );
}
