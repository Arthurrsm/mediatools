"use client";
import dynamic from "next/dynamic";

/**
 * O editor cria IDs aleatórios para trilhas e clipes ao abrir. Renderizá-lo só no navegador
 * evita a diferença entre o HTML do servidor e o do cliente (erro de hidratação).
 */
const VideoEditor = dynamic(() => import("./VideoEditor"), {
  ssr: false,
  loading: () => <p className="py-16 text-center text-sm text-muted">Carregando o editor…</p>,
});
export default VideoEditor;
