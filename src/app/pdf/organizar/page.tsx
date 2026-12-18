import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/convert/PdfOrganize";

export const metadata = toolMetadata("pdf-organize");

export default function Page() {
  return (
    <ToolPage id="pdf-organize">
      <Tool />
    </ToolPage>
  );
}
