import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/image/ImageResize";

export const metadata = toolMetadata("image-resize");

export default function Page() {
  return (
    <ToolPage id="image-resize">
      <Tool />
    </ToolPage>
  );
}
