import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/convert/PdfMerge";

export const metadata = toolMetadata("pdf-merge");

export default function Page() {
  return (
    <ToolPage id="pdf-merge">
      <Tool />
    </ToolPage>
  );
}
