import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/image/ImageConverter";

export const metadata = toolMetadata("image-converter");

export default function Page() {
  return (
    <ToolPage id="image-converter">
      <Tool />
    </ToolPage>
  );
}
