import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoEditorClient";

export const metadata = toolMetadata("video-editor");

export default function Page() {
  return (
    <ToolPage id="video-editor" wide>
      <Tool />
    </ToolPage>
  );
}
