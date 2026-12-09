"use client";
import { useState } from "react";
import { useMediaInfo } from "./useMediaInfo";
import { useObjectUrl } from "./useObjectUrl";

/** Arquivo único + análise FFprobe + URL de pré-visualização. */
export function useMediaFile() {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0] ?? null;
  const media = useMediaInfo(file);
  const url = useObjectUrl(file);
  return { files, setFiles, file, media, info: media.info, url };
}
