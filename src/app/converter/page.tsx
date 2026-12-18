import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/convert/FileConverter";

export const metadata = toolMetadata("file-converter");

export default function Page() {
  return (
    <ToolPage id="file-converter" wide>
      <Tool />
    </ToolPage>
  );
}
