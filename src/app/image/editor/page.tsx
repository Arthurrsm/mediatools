import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/image/ImageEditor";

export const metadata = toolMetadata("image-editor");

export default function Page() {
  return (
    <ToolPage id="image-editor" wide>
      <Tool />
    </ToolPage>
  );
}
