import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/image/ThumbnailCreator";

export const metadata = toolMetadata("image-thumbnail");

export default function Page() {
  return (
    <ToolPage id="image-thumbnail">
      <Tool />
    </ToolPage>
  );
}
