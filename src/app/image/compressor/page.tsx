import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/image/ImageCompressor";

export const metadata = toolMetadata("image-compressor");

export default function Page() {
  return (
    <ToolPage id="image-compressor">
      <Tool />
    </ToolPage>
  );
}
