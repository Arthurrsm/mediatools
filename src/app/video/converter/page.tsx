import { ToolPage } from "@/components/tool/ToolPage";
import { toolMetadata } from "@/lib/tools/metadata";
import Tool from "@/tools/video/VideoConverter";

export const metadata = toolMetadata("video-converter");

export default function Page() {
  return (
    <ToolPage id="video-converter">
      <Tool />
    </ToolPage>
  );
}
