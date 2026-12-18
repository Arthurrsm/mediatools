import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/convert/PdfSplit";

export const metadata = toolMetadata("pdf-split");

export default function Page() {
  return (
    <ToolPage id="pdf-split">
      <Tool />
    </ToolPage>
  );
}
