/**
 * Testes ponta a ponta com arquivos reais: abre cada ferramenta no Chromium,
 * envia mídias, executa o processamento de verdade (FFmpeg.wasm etc.), baixa o
 * resultado e valida com o ffprobe do sistema.
 *
 * Pré-requisitos: `npm run build`, `npm start` com MEDIATOOLS_TEST_ALLOW_HOSTS=127.0.0.1:8099,
 * Playwright + Chromium e FFmpeg instalados. Uso: BASE_URL=http://localhost:3000 npm run test:e2e
 * Filtrar: node tests/e2e/run.mjs video/cutter
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startFixtureServer } from "./server.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const FX = join(here, "..", "fixtures");
const OUT = join(here, "..", "output");
const BASE = process.env.BASE_URL || "http://localhost:3000";
const FXS = "http://127.0.0.1:8099";
const filter = process.argv[2];

const probe = (f) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", f]).toString());
const vstream = (p) => p.streams.find((s) => s.codec_type === "video");
const astream = (p) => p.streams.find((s) => s.codec_type === "audio");
const dur = (p) => Number(p.format.duration);
function assert(c, msg) { if (!c) throw new Error(msg); }
const near = (a, b, tol, what) => assert(Math.abs(a - b) <= tol, `${what}: esperado ~${b}, obtido ${a}`);

const fx = (n) => join(FX, n);
const sel = (id, v) => async (p) => { await p.selectOption(`#${id}`, String(v)); };
const click = (text) => async (p) => { await p.getByRole("radio", { name: text, exact: true }).click(); };
const typeTime = (id, v) => async (p) => { await p.fill(`#${id}`, v); await p.press(`#${id}`, "Enter"); };
const steps = (...fns) => async (p) => { for (const f of fns) await f(p); };

const vecSetup = (fmt) => steps(
  async (p) => { await p.getByTestId("editor-blank").click(); await p.waitForSelector("[data-testid=editor-canvas]"); },
  async (p) => {
    const cv = p.locator("[data-testid=editor-canvas]");
    const at = async (x, y) => { await cv.evaluate((el) => { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: "center" }); }); const b = await cv.boundingBox(), k = b.width / 1280; return [b.x + x * k, b.y + y * k]; };
    const drag = async (a, b) => { await p.mouse.move(...(await at(...a))); await p.mouse.down(); await p.mouse.move(...(await at(...b)), { steps: 6 }); await p.mouse.up(); };
    await p.getByRole("button", { name: "Retângulo", exact: true }).click(); await drag([100, 100], [400, 300]);
    await p.getByRole("button", { name: "Elipse", exact: true }).click(); await drag([500, 100], [800, 300]);
    await p.getByRole("button", { name: "Selecionar e mover", exact: true }).click();
    await p.keyboard.press("Control+a"); await p.keyboard.press("Control+g");
    await p.getByRole("button", { name: "Texto", exact: true }).click(); await p.mouse.click(...(await at(640, 500)));
    await p.evaluate(() => document.activeElement?.blur());
    await p.locator("#ed-fmt").selectOption(fmt);
  },
);
const cases = [
  { route: "/video/converter", name: "webm→mp4 (cópia)", files: ["sample.webm"], count: 1, check: ([f]) => { const p = probe(f); assert(vstream(p).codec_name === "vp9", "codec copiado"); near(dur(p), 6, 0.3, "duração"); } },
  { route: "/video/converter", name: "mp4→avi (recodificação)", files: ["sample.mp4"], setup: sel("fmt", "avi"), count: 1, check: ([f]) => { const p = probe(f); assert(vstream(p).codec_name === "mpeg4", "mpeg4"); assert(astream(p).codec_name === "mp3", "mp3"); } },
  { route: "/video/converter", name: "mp4→webm", files: ["sample.mp4"], setup: sel("fmt", "webm"), count: 1, check: ([f]) => { const p = probe(f); assert(vstream(p).codec_name === "vp8", "vp8"); assert(astream(p).codec_name === "opus", "opus"); } },
  { route: "/video/compressor", name: "720p→360p", files: ["sample.mp4"], setup: steps(click("Baixa"), sel("res", 240)), count: 1, check: ([f]) => { const p = probe(f); assert(vstream(p).height === 240, `altura ${vstream(p).height}`); } },
  { route: "/video/compressor", name: "tamanho alvo", files: ["sample.mp4"], setup: steps(click("Por tamanho final"), async (p) => { await p.fill("#tmb", "1"); }), count: 1, check: ([f]) => { const p = probe(f); assert(Number(p.format.size) < 1.6 * 1024 * 1024, `tamanho ${p.format.size}`); } },
  { route: "/video/cutter", name: "trecho preciso 2–5 s", files: ["sample.mp4"], setup: steps(typeTime("t-start", "2"), typeTime("t-end", "5")), count: 1, check: ([f]) => near(dur(probe(f)), 3, 0.15, "duração") },
  { route: "/video/cutter", name: "corte rápido", files: ["sample.mp4"], setup: steps(typeTime("t-end", "6"), click("Rápido (sem perda)")), count: 1, check: ([f]) => near(dur(probe(f)), 6, 1.5, "duração") },
  { route: "/video/split", name: "3 partes exatas", files: ["sample.mp4"], setup: click("Exato"), count: 3, check: (fs) => fs.forEach((f) => near(dur(probe(f)), 4, 0.3, "parte")) },
  { route: "/video/extract-audio", name: "mp3", files: ["sample.mp4"], count: 1, check: ([f]) => { const p = probe(f); assert(astream(p).codec_name === "mp3", "mp3"); assert(!vstream(p), "sem vídeo"); } },
  { route: "/video/extract-audio", name: "m4a cópia", files: ["sample.mp4"], setup: sel("fmt", "m4a"), count: 1, check: ([f]) => assert(astream(probe(f)).codec_name === "aac", "aac") },
  { route: "/video/resize", name: "1080x1920 com barras", files: ["sample.mp4"], setup: sel("preset", "1080x1920"), count: 1, check: ([f]) => { const v = vstream(probe(f)); assert(v.width === 1080 && v.height === 1920, `${v.width}x${v.height}`); } },
  { route: "/video/to-gif", name: "gif", files: ["sample.mp4"], count: 1, check: ([f]) => { const v = vstream(probe(f)); assert(v.codec_name === "gif" && v.width === 480, "gif 480"); } },
  { route: "/video/gif-maker", name: "gif por trecho", files: ["sample.mp4"], count: 1, check: ([f]) => assert(vstream(probe(f)).codec_name === "gif", "gif") },
  { route: "/video/speed", name: "2x", files: ["sample.mp4"], count: 1, check: ([f]) => near(dur(probe(f)), 6, 0.3, "duração") },
  { route: "/video/speed", name: "0.5x tom alterado", files: ["sample.mp4"], setup: steps(async (p) => { await p.getByRole("radio", { name: "0,5x" }).click(); }, click("Alterar o tom junto")), count: 1, check: ([f]) => near(dur(probe(f)), 24, 0.6, "duração") },
  { route: "/video/remove-audio", name: "sem áudio", files: ["sample.mp4"], count: 1, check: ([f]) => { const p = probe(f); assert(!astream(p) && vstream(p), "sem áudio"); } },
  { route: "/video/extract-frames", name: "5 frames", files: ["sample.mp4"], setup: click("N frames distribuídos"), fill: ["#ct", "5"], count: 5, check: (fs) => fs.forEach((f) => assert(vstream(probe(f)).codec_name === "png", "png")) },
  { route: "/video/extract-frames", name: "1 frame jpg", files: ["sample.mp4"], setup: click("JPG"), count: 1, check: ([f]) => assert(vstream(probe(f)).codec_name === "mjpeg", "jpg") },
  { route: "/video/extract-frames", name: "a cada 4 s em webp (trecho inteiro)", files: ["sample.mp4"], setup: steps(click("A cada X segundos"), click("WebP")), fill: ["#iv", "4"], count: 3,
    check: (fs) => fs.forEach((f) => assert(vstream(probe(f)).codec_name === "webp", "webp")) },
  { route: "/video/extract-frames", name: "trecho 2–6 s a cada 2 s → editar", files: ["sample.mp4"], setup: steps(click("A cada X segundos"), typeTime("rs", "2"), typeTime("re", "6")), fill: ["#iv", "2"], count: 3,
    after: async (p) => {
      assert((await p.textContent("[data-testid=gallery]")).includes("00:00:06"), "rótulo do último frame");
      await p.locator("[data-testid=edit]").first().click();
      await p.waitForURL("**/image/editor");
      await p.waitForFunction(() => document.querySelector("[data-testid=editor-dims]")?.textContent?.startsWith("640 × 360"), null, { timeout: 15000 });
    } },
  { route: "/video/crop", name: "1:1", files: ["sample.mp4"], setup: click("1:1"), count: 1, check: ([f]) => { const v = vstream(probe(f)); assert(v.width === 360 && v.height === 360, `${v.width}x${v.height}`); } },
  { route: "/video/watermark", name: "texto", files: ["sample.mp4"], count: 1, check: ([f]) => { const p = probe(f); assert(vstream(p).width === 640 && astream(p), "ok"); } },
  { route: "/video/watermark", name: "imagem", files: ["sample.mp4"], setup: steps(click("Imagem / logo"), async (p) => { await p.locator("[data-testid=file-input]").nth(1).setInputFiles(fx("image.png")); }), count: 1, check: ([f]) => assert(vstream(probe(f)).width === 640, "ok") },
  { route: "/video/merge", name: "normalizando (com e sem áudio)", files: ["sample.mp4", "noaudio.mp4"], waitInfo: false, wait: "text=Os vídeos diferem", count: 1, check: ([f]) => { const p = probe(f); near(dur(p), 16, 0.4, "duração"); assert(astream(p), "áudio"); assert(vstream(p).width === 640, "res do primeiro"); } },
  { route: "/video/merge", name: "sem recodificar", files: ["sample.mp4", "sample.mp4"], waitInfo: false, wait: "text=Os vídeos são compatíveis", count: 1, check: ([f]) => near(dur(probe(f)), 24, 0.4, "duração") },
  { route: "/audio/converter", name: "mp3→flac + wav→ogg (lote)", files: ["noisy.mp3", "speech_silence.wav"], waitInfo: false, setup: sel("afmt", "flac"), count: 2, check: (fs) => fs.forEach((f) => assert(astream(probe(f)).codec_name === "flac", "flac")) },
  { route: "/audio/compressor", name: "wav→mp3", files: ["speech_silence.wav"], count: 1, check: ([f]) => { const p = probe(f); assert(astream(p).codec_name === "mp3" && Number(p.format.size) < 200000, "menor"); } },
  { route: "/audio/compressor", name: "opus", files: ["speech_silence.wav"], setup: sel("cf", "opus"), count: 1, check: ([f]) => assert(astream(probe(f)).codec_name === "opus", "opus") },
  { route: "/audio/cutter", name: "trecho com fade", files: ["noisy.mp3"], setup: steps(typeTime("t-start", "1"), typeTime("t-end", "4")), count: 1, check: ([f]) => near(dur(probe(f)), 3, 0.15, "duração") },
  { route: "/audio/normalize", name: "LUFS 2 passos", files: ["noisy.mp3"], count: 1, after: async (p) => assert((await p.textContent("[data-testid=report]")).includes("LUFS"), "relatório"), check: ([f]) => assert(astream(probe(f)), "áudio") },
  { route: "/audio/normalize", name: "pico", files: ["noisy.mp3"], setup: click("Pico"), count: 1, check: ([f]) => assert(astream(probe(f)), "áudio") },
  { route: "/audio/normalize", name: "dinâmica", files: ["noisy.mp3"], setup: click("Dinâmica (nivelar volume)"), count: 1, check: ([f]) => assert(astream(probe(f)), "áudio") },
  { route: "/audio/remove-silence", name: "detectar + remover", files: ["speech_silence.wav"], setup: steps(click("Remover totalmente"), async (p) => { await p.click("[data-testid=detect]"); await p.waitForSelector("[data-testid=silences]", { timeout: 60000 }); const t = await p.textContent("[data-testid=silences]"); assert(/1 intervalo/.test(t), t); }), count: 1, check: ([f]) => near(dur(probe(f)), 6, 0.6, "duração") },
  { route: "/audio/channels", name: "estéreo→mono", files: ["song.wav"], count: 1, check: ([f]) => assert(astream(probe(f)).channels === 1, "mono") },
  { route: "/audio/channels", name: "mono→estéreo", files: ["noisy.mp3"], setup: sel("op", "swap"), count: 1, check: ([f]) => assert(astream(probe(f)).channels === 2, "estéreo") },
  { route: "/audio/noise-removal", name: "FFT", files: ["noisy.mp3"], setup: sel("hum", 60), count: 1, check: ([f]) => assert(astream(probe(f)).codec_name === "pcm_s16le", "wav") },
  { route: "/audio/noise-removal", name: "NLM", files: ["noisy.mp3"], setup: click("NLM"), count: 1, check: ([f]) => assert(astream(probe(f)), "ok") },
  { route: "/audio/vocal-separator", name: "voz + instrumental", files: ["song.wav"], count: 2, timeout: 240000, check: (fs) => fs.forEach((f) => { const p = probe(f); assert(astream(p).codec_name === "mp3", "mp3"); near(dur(p), 8, 0.2, "duração"); }) },
  { route: "/audio/ringtone", name: "m4r", files: ["noisy.mp3"], count: 1, check: ([f]) => { const p = probe(f); assert(astream(p).codec_name === "aac", "aac"); assert(dur(p) <= 40.1, "≤40s"); } },
  { route: "/subtitles/extract", name: "srt do mkv", files: ["with_subs.mkv"], count: 1, check: ([f]) => assert(readFileSync(f, "utf8").includes("Olá mundo"), "conteúdo") },
  { route: "/subtitles/converter", name: "srt→vtt", files: ["sub.srt"], waitInfo: false, count: 1, check: ([f]) => { const t = readFileSync(f, "utf8"); assert(t.startsWith("WEBVTT") && t.includes("00:00:04.000 --> 00:00:06.500"), t); } },
  { route: "/subtitles/converter", name: "srt→ass com atraso", files: ["sub.srt"], waitInfo: false, setup: steps(sel("tf", "ass"), async (p) => p.fill("#off", "1.5")), count: 1, check: ([f]) => { const t = readFileSync(f, "utf8"); assert(t.includes("Dialogue: 0,0:00:02.50,0:00:04.50") && t.includes("{\\i1}linha{\\i0}"), t); } },
  { route: "/subtitles/editor", name: "editar e exportar vtt", files: ["sub.srt"], waitInfo: false, noRun: true, setup: steps(async (p) => { await p.fill('[aria-label="Texto do bloco 1"]', "Texto editado"); }, sel("ef", "vtt")), exportBtn: "[data-testid=export]", count: 1, check: ([f]) => { const t = readFileSync(f, "utf8"); assert(t.includes("Texto editado") && t.startsWith("WEBVTT"), t); } },
  { route: "/image/converter", name: "png→webp/ico/bmp", files: ["image.png"], waitInfo: false, setup: sel("if", "webp"), count: 1, check: ([f]) => assert(vstream(probe(f)).codec_name === "webp", "webp") },
  { route: "/image/converter", name: "png→ico", files: ["image.png"], waitInfo: false, setup: sel("if", "ico"), count: 1, check: ([f]) => assert(readFileSync(f).readUInt16LE(4) === 6, "6 tamanhos") },
  { route: "/image/converter", name: "jpg→bmp", files: ["image.jpg"], waitInfo: false, setup: sel("if", "bmp"), count: 1, check: ([f]) => { const v = vstream(probe(f)); assert(v.codec_name === "bmp" && v.width === 800, "bmp"); } },
  { route: "/image/converter", name: "png→tiff (ffmpeg)", files: ["image.png"], waitInfo: false, setup: sel("if", "tiff"), count: 1, check: ([f]) => assert(vstream(probe(f)).codec_name === "tiff", "tiff") },
  { route: "/image/converter", name: "png→gif (ffmpeg)", files: ["image.png"], waitInfo: false, setup: sel("if", "gif"), count: 1, check: ([f]) => assert(vstream(probe(f)).codec_name === "gif", "gif") },
  // O Chromium não codifica AVIF via Canvas e o núcleo FFmpeg.wasm não tem AV1: a interface deve avisar e bloquear
  { route: "/image/converter", name: "avif indisponível é avisado", files: ["image.png"], waitInfo: false, setup: sel("if", "avif"), noRun: true, wait: "text=não codifica AVIF", count: 0,
    after: async (p) => assert(await p.isDisabled("[data-testid=run]"), "botão deveria estar desabilitado") },
  { route: "/image/compressor", name: "png→webp q75", files: ["image.png"], waitInfo: false, count: 1, check: ([f]) => assert(vstream(probe(f)).codec_name === "webp", "webp") },
  { route: "/image/resize", name: "50%", files: ["image.png"], waitInfo: false, setup: click("Porcentagem"), count: 1, check: ([f]) => { const v = vstream(probe(f)); assert(v.width === 400 && v.height === 300, `${v.width}x${v.height}`); } },
  { route: "/image/editor", name: "girar, desfazer, recortar 1:1, forma com borda, ajustes, texto, camadas arrastáveis → JPG", files: ["image.png"], waitInfo: false, noRun: true, wait: "[data-testid=editor-canvas]",
    setup: steps(
      async (p) => { await p.waitForFunction(() => document.querySelector("[data-testid=editor-dims]")?.textContent?.startsWith("800 × 600")); },
      async (p) => { await p.getByLabel("Girar 90° à direita").click(); assert((await p.textContent("[data-testid=editor-dims]")).startsWith("600 × 800"), "girou"); },
      async (p) => { await p.getByRole("button", { name: "Desfazer" }).click(); assert((await p.textContent("[data-testid=editor-dims]")).startsWith("800 × 600"), "desfez"); },
      async (p) => { await p.getByRole("button", { name: "Refazer" }).click(); assert((await p.textContent("[data-testid=editor-dims]")).startsWith("600 × 800"), "refez"); },
      async (p) => { await p.getByRole("button", { name: "Recortar", exact: true }).click(); await p.waitForSelector("[data-testid=editor-crop]"); },
      click("1:1"),
      async (p) => { await p.getByRole("button", { name: "Aplicar recorte" }).click(); assert((await p.textContent("[data-testid=editor-dims]")).startsWith("480 × 480"), "recortou"); },
      // Fundo em preto e branco (selecionado pela lista de camadas)
      async (p) => { await p.locator("[data-testid=layer-row]", { hasText: "Fundo" }).click(); await p.fill("#ed-grayscale", "100"); },
      // Retângulo desenhado arrastando: só borda vermelha, sem preenchimento
      async (p) => {
        await p.getByRole("button", { name: "Retângulo", exact: true }).click();
        const b = await p.locator("[data-testid=editor-canvas]").boundingBox();
        await p.mouse.move(b.x + b.width * 0.25, b.y + b.height * 0.25);
        await p.mouse.down(); await p.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.6, { steps: 6 }); await p.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.75, { steps: 6 }); await p.mouse.up();
        await p.getByLabel("Preenchimento", { exact: true }).uncheck();
        await p.fill("#pp-sw", "10"); await p.press("#pp-sw", "Enter");
        await p.locator("#pp-stroke").evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "#ff0000"); el.dispatchEvent(new Event("input", { bubbles: true })); });
        await p.waitForTimeout(200);
        const px = await p.evaluate(() => { const c = document.querySelector("[data-testid=editor-canvas]"); const x = c.getContext("2d"); return [Array.from(x.getImageData(120, 240, 1, 1).data), Array.from(x.getImageData(240, 240, 1, 1).data)]; });
        const [edge, mid] = px;
        assert(edge[0] > 200 && edge[1] < 60 && edge[2] < 60, `borda vermelha: ${edge}`);
        assert(Math.abs(mid[0] - mid[1]) < 12 && Math.abs(mid[1] - mid[2]) < 12, `centro transparente sobre fundo P&B: ${mid}`);
      },
      // Texto
      async (p) => {
        await p.getByRole("button", { name: "Texto", exact: true }).click();
        const b = await p.locator("[data-testid=editor-canvas]").boundingBox();
        await p.mouse.click(b.x + b.width / 2, b.y + b.height * 0.15);
        await p.fill("[data-testid=editor-text]", "Olá");
      },
      // Arrastar a camada de texto (topo) para baixo do retângulo
      async (p) => {
        const names = async () => (await p.locator("[data-testid=layer-row] span.truncate").allTextContents());
        let n = await names();
        assert(n[0] === "Texto" && n[1] === "Retângulo" && n[2] === "Fundo", `ordem inicial ${n}`);
        const r0 = await p.locator("[data-testid=layer-row]").nth(0).boundingBox(), r1 = await p.locator("[data-testid=layer-row]").nth(1).boundingBox();
        await p.mouse.move(r0.x + r0.width * 0.45, r0.y + r0.height / 2); await p.mouse.down();
        await p.mouse.move(r0.x + r0.width * 0.45, r1.y + r1.height * 0.9, { steps: 8 }); await p.mouse.up();
        n = await names();
        assert(n[0] === "Retângulo" && n[1] === "Texto" && n[2] === "Fundo", `ordem após arrastar ${n}`);
        await p.getByRole("button", { name: "Desfazer" }).click();
        n = await names();
        assert(n[0] === "Texto", `desfazer reordenação ${n}`);
      },
      async (p) => { await p.locator("#ed-fmt").selectOption("jpg"); },
    ),
    exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const v = vstream(probe(f)); assert(v.codec_name === "mjpeg" && v.width === 480 && v.height === 480, `${v.codec_name} ${v.width}x${v.height}`); } },
  { route: "/image/editor", name: "pincel, borracha (máscara), conta-gotas, Ctrl+A, copiar/colar, menu → PNG com transparência", files: ["image.png"], waitInfo: false, noRun: true, wait: "[data-testid=editor-canvas]",
    setup: steps(
      async (p) => { await p.waitForFunction(() => document.querySelector("[data-testid=editor-dims]")?.textContent?.startsWith("800 × 600")); },
      async (p) => {
        const cv = p.locator("[data-testid=editor-canvas]");
        await cv.scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
        // a barra de opções do pincel/borracha muda a posição do canvas: mede de novo a cada ação
        const at = async (x, y) => { await cv.evaluate((el) => { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: "center" }); }); const b = await cv.boundingBox(), k = b.width / 800; return [b.x + x * k, b.y + y * k]; };
        const drag = async (pts) => { await p.mouse.move(...(await at(...pts[0]))); await p.mouse.down(); for (const pt of pts.slice(1)) await p.mouse.move(...(await at(...pt)), { steps: 8 }); await p.mouse.up(); };
        const px = async (x, y) => { await p.waitForTimeout(150); return p.evaluate(([x, y]) => Array.from(document.querySelector("[data-testid=editor-canvas]").getContext("2d").getImageData(x, y, 1, 1).data), [x, y]); };
        const rows = () => p.locator("[data-testid=layer-row]").count();
        // Pincel: cada traço vira uma camada com a cor atual
        await p.getByRole("button", { name: "Pincel", exact: true }).click();
        await drag([[100, 100], [300, 120]]);
        assert(await rows() === 2, "traço vira camada");
        const c = await px(200, 110); assert(c[2] > 200 && c[0] < 100, `cor do pincel ${c}`);
        // Conta-gotas pega a cor do traço
        await p.getByRole("button", { name: "Conta-gotas", exact: true }).click();
        await p.mouse.click(...(await at(200, 110)));
        assert((await p.getByTestId("editor-color").inputValue()) === "#3b82f6", "conta-gotas");
        // Borracha no fundo (travado): vira máscara, a exportação fica transparente
        await p.getByRole("button", { name: "Borracha (máscara da camada)", exact: true }).click();
        await drag([[500, 400], [700, 400]]);
        assert((await px(600, 400))[3] === 0, "borracha apagou o fundo");
        await p.getByRole("button", { name: "Desfazer" }).click();
        assert((await px(600, 400))[3] === 255, "desfazer borracha");
        await p.getByRole("button", { name: "Refazer" }).click();
        // Seleção múltipla, copiar e colar
        await p.getByRole("button", { name: "Selecionar e mover", exact: true }).click();
        await p.keyboard.press("Control+a");
        await p.waitForSelector("[data-testid=editor-selection]"); // o fundo travado fica de fora
        await p.keyboard.press("Control+c"); await p.keyboard.press("Control+v");
        assert(await rows() === 3, "colou a camada do traço");
        // Menu do botão direito: excluir
        await p.keyboard.press("Escape");
        await p.mouse.click(...(await at(200, 110)), { button: "right" });
        await p.waitForSelector("[data-testid=editor-menu]");
        await p.getByRole("menuitem", { name: "Excluir" }).click();
        assert(await rows() === 2, "excluiu pelo menu");
      },
    ),
    exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const v = vstream(probe(f)); assert(v.codec_name === "png" && v.width === 800 && /a/.test(v.pix_fmt), `${v.codec_name} ${v.pix_fmt}`); } },
  { route: "/image/editor", name: "grupos, sombra, mesclagem, seleção + Delete, varinha, balde, filtro, mesclar → PNG", files: ["image.png"], waitInfo: false, noRun: true, wait: "[data-testid=editor-canvas]",
    setup: steps(
      async (p) => { await p.waitForFunction(() => document.querySelector("[data-testid=editor-dims]")?.textContent?.startsWith("800 × 600")); },
      async (p) => {
        const cv = p.locator("[data-testid=editor-canvas]");
        const at = async (x, y) => { await cv.evaluate((el) => { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: "center" }); }); const b = await cv.boundingBox(), k = b.width / 800; return [b.x + x * k, b.y + y * k]; };
        const drag = async (pts) => { await p.mouse.move(...(await at(...pts[0]))); await p.mouse.down(); for (const pt of pts.slice(1)) await p.mouse.move(...(await at(...pt)), { steps: 8 }); await p.mouse.up(); };
        const px = async (x, y) => { await p.waitForTimeout(200); return p.evaluate(([x, y]) => Array.from(document.querySelector("[data-testid=editor-canvas]").getContext("2d").getImageData(x, y, 1, 1).data), [x, y]); };
        const names = () => p.locator("[data-testid=layer-row]").allInnerTexts().then((a) => a.map((t) => t.split("\n")[0]));
        const tool = (n) => p.getByRole("button", { name: n, exact: true }).click();
        const color = (hex) => p.getByTestId("editor-color").evaluate((el, hex) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, hex); el.dispatchEvent(new Event("input", { bubbles: true })); }, hex);
        const blur = () => p.evaluate(() => document.activeElement?.blur());
        // Duas formas → grupo (Ctrl+G) → mover o grupo inteiro
        await color("#ff0000");
        await tool("Retângulo"); await drag([[100, 100], [250, 200]]);
        await tool("Elipse"); await drag([[300, 100], [450, 200]]);
        await tool("Selecionar e mover");
        await p.keyboard.press("Control+a"); await p.keyboard.press("Control+g");
        let n = await names(); assert(n.length === 4 && n[0] === "Grupo", `grupo ${n}`);
        await drag([[175, 150], [175, 350]]);
        let c = await px(120, 320); assert(c[0] > 240 && c[1] < 20, `grupo movido ${c}`);
        // Sombra projetada e modo de mesclagem no grupo
        await p.getByTestId("editor-fx").locator("summary").click();
        await p.getByTestId("editor-fx").getByText("Sombra projetada").click();
        await p.locator("#pp-blend").selectOption("multiply");
        await blur();
        c = await px(200, 330); assert(c[0] < 20 && c[1] < 20, `multiplicação sobre o verde ${c}`);
        // Desagrupar e desfazer
        await p.keyboard.press("Control+Shift+g"); assert((await names()).length === 3, "desagrupou");
        await p.keyboard.press("Control+z"); assert((await names()).length === 4, "desfez");
        // Seleção retangular no fundo + Delete = máscara
        await p.locator("[data-testid=layer-row]").filter({ hasText: /^FundoImagem$/ }).click();
        await tool("Letreiro retangular"); await drag([[600, 450], [750, 550]]);
        await p.waitForSelector("[data-testid=editor-ants]", { state: "visible" });
        await p.keyboard.press("Delete");
        assert((await px(680, 500))[3] === 0, "Delete apagou a seleção");
        await p.keyboard.press("Control+d");
        // Varinha + camada via cópia
        await tool("Varinha mágica"); await p.mouse.click(...(await at(50, 400)));
        await p.waitForSelector("[data-testid=editor-ants]", { state: "visible" });
        await p.keyboard.press("Control+j"); assert((await names()).includes("Fundo (cópia)"), "camada via cópia");
        // Balde de tinta
        await color("#00ff00"); await tool("Balde de tinta"); await p.mouse.click(...(await at(680, 500)));
        c = await px(680, 500); assert(c[1] > 240 && c[0] < 20 && c[3] === 255, `balde ${c}`);
        // Filtro (Desfoque gaussiano) no fundo
        await p.locator("[data-testid=layer-row]").filter({ hasText: /^FundomáscaraImagem$/ }).click();
        await p.getByTestId("editor-menubar").getByRole("menuitem", { name: "Filtro", exact: true }).click();
        await p.getByRole("menuitem", { name: /Desfoque gaussiano/ }).click();
        await p.getByRole("button", { name: "Aplicar filtro" }).click();
        c = await px(533, 300); assert(c[0] > 40 && c[0] < 220, `desfoque na borda ${c}`);
        // Mesclar visíveis
        await p.keyboard.press("Control+Shift+e"); assert((await names()).length === 1, "mesclou");
      },
    ),
    exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const v = vstream(probe(f)); assert(v.codec_name === "png" && v.width === 800, `${v.codec_name}`); } },
  { route: "/image/editor", name: "exportar SVG vetorial", files: [], waitInfo: false, noRun: true, setup: vecSetup("svg"), exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const t = readFileSync(f, "utf8"); assert(f.endsWith(".svg") && t.includes("<svg") && (t.match(/<path /g) || []).length >= 2 && t.includes("<text") && t.includes("<g id=\"Grupo"), "svg com vetores, texto e grupo"); } },
  { route: "/image/editor", name: "exportar PDF", files: [], waitInfo: false, noRun: true, setup: vecSetup("pdf"), exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const b = readFileSync(f); assert(f.endsWith(".pdf") && b.subarray(0, 5).toString() === "%PDF-" && /MediaBox\s*\[\s*0 0 1280 720/.test(b.toString("latin1")), "pdf 1280x720"); } },
  { route: "/image/editor", name: "exportar AI", files: [], waitInfo: false, noRun: true, setup: vecSetup("ai"), exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const b = readFileSync(f); assert(f.endsWith(".ai") && b.subarray(0, 5).toString() === "%PDF-", "ai (pdf)"); } },
  { route: "/image/editor", name: "exportar PSD com camadas", files: [], waitInfo: false, noRun: true, setup: vecSetup("psd"), exportBtn: "[data-testid=editor-save]", count: 1,
    check: ([f]) => { const b = readFileSync(f), t = b.toString("latin1"); assert(f.endsWith(".psd") && t.startsWith("8BPS") && b.readUInt32BE(14) === 720 && b.readUInt32BE(18) === 1280 && t.includes("lsct"), "psd 1280x720 com grupo"); } },
  { route: "/video/editor", name: "clipes + título → MP4", files: [], waitInfo: false, noRun: true, count: 1, timeout: 300000,
    setup: steps(
      async (p) => { await p.waitForSelector("[data-testid=ve-canvas]"); await p.setInputFiles("[data-testid=ve-file]", [fx("sample.mp4"), fx("image.jpg")]); await p.waitForFunction(() => document.querySelectorAll("[data-testid=ve-media-card]").length === 2, null, { timeout: 90000 }); },
      async (p) => { for (const c of await p.locator("[data-testid=ve-media-card]").all()) await c.click(); assert(await p.locator("[data-testid=ve-clip]").count() === 2, "2 clipes"); },
      async (p) => { await p.getByTestId("ve-library").getByRole("tab", { name: "Texto" }).click(); await p.getByTestId("ve-text-card").first().click(); assert(await p.locator("[data-testid=ve-clip]").count() === 3, "título"); },
    ),
    after: async (p) => {
      await p.getByTestId("ve-export-open").click();
      await p.getByTestId("ve-export-run").click();
      await p.waitForSelector("[data-testid=ve-export-done], [data-testid=ve-export] p.text-danger", { timeout: 300000 });
      assert(await p.getByTestId("ve-export-done").count() === 1, "exportação concluída");
    },
    exportAfter: "[data-testid=ve-download]",
    check: ([f]) => { const p = probe(f); assert(vstream(p).codec_name === "h264" && vstream(p).width === 640, `vídeo ${vstream(p).codec_name}`); assert(astream(p), "áudio"); assert(dur(p) > 11, `duração ${dur(p)}`); } },
  { route: "/video/editor", name: "fundo transparente → WebM com alfa", files: [], waitInfo: false, noRun: true, count: 1, timeout: 300000,
    setup: async (p) => {
      await p.waitForSelector("[data-testid=ve-canvas]");
      await p.getByTestId("ve-transparent").click();
      await p.getByTestId("ve-library").getByRole("tab", { name: "Texto" }).click(); await p.getByTestId("ve-text-card").first().click();
    },
    after: async (p) => {
      await p.getByTestId("ve-export-open").click();
      assert(await p.locator("[data-testid=ve-export] select").first().inputValue() === "webm", "WebM por padrão");
      await p.getByTestId("ve-export-run").click();
      await p.waitForSelector("[data-testid=ve-export-done], [data-testid=ve-export] p.text-danger", { timeout: 300000 });
      assert(await p.getByTestId("ve-export-done").count() === 1, "exportação concluída");
    },
    exportAfter: "[data-testid=ve-download]",
    check: ([f]) => { const v = vstream(probe(f)); assert(["vp9", "vp8"].includes(v.codec_name) && v.tags?.alpha_mode === "1", `alfa ${v.codec_name} ${JSON.stringify(v.tags)}`); } },
  { route: "/image/thumbnail", name: "exportar", files: [], waitInfo: false, noRun: true, exportBtn: "[data-testid=export]", count: 1, check: ([f]) => { const v = vstream(probe(f)); assert(v.width === 1280 && v.height === 720, "1280x720"); } },
  { route: "/media/analyzer", name: "análise", files: ["with_subs.mkv"], waitInfo: false, noRun: true, wait: "[data-testid=analysis]", after: async (p) => { const t = await p.textContent("main"); assert(t.includes("h264") && t.includes("Legenda") && t.includes("640 × 360"), "dados"); }, count: 0 },
  // Links (servidor de fixtures local)
  { route: "/youtube", name: "arquivo direto (CORS) → MP4 trecho", url: `${FXS}/cors/sample.mp4`, setup: steps(async (p) => p.getByLabel("Baixar somente um trecho").check(), typeTime("t-start", "1"), typeTime("t-end", "4")), count: 1, check: ([f]) => near(dur(probe(f)), 3, 0.2, "duração") },
  { route: "/youtube", name: "arquivo sem CORS → proxy → MP3", url: `${FXS}/nocors/sample.mp4`, setup: click("MP3 (somente áudio)"), count: 1, check: ([f]) => { const p = probe(f); assert(astream(p).codec_name === "mp3" && !vstream(p), "mp3"); near(dur(p), 12, 0.3, "duração"); } },
  { route: "/youtube", name: "HLS → MP4", url: `${FXS}/cors/hls/index.m3u8`, count: 1, check: ([f]) => { const p = probe(f); near(dur(p), 12, 0.4, "duração"); assert(vstream(p).codec_name === "h264", "h264"); } },
  { route: "/youtube/cutter", name: "HLS sem CORS recortado", url: `${FXS}/nocors/hls/index.m3u8`, setup: steps(typeTime("t-start", "5"), typeTime("t-end", "7")), count: 1, check: ([f]) => near(dur(probe(f)), 2, 0.2, "duração") },
  { route: "/youtube", name: "página HTML recusada", url: `${FXS}/cors/page.html`, noRun: true, wait: "text=não um arquivo de mídia", count: 0 },
  { route: "/youtube", name: "SSRF bloqueado", url: "http://169.254.169.254/latest/meta-data", noRun: true, wait: "text=não são permitidos", count: 0 },
];

async function runCase(browser, c) {
  const dir = join(OUT, `${c.route.replace(/\//g, "_")}_${c.name.replace(/[^\w]+/g, "_")}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.env.MT_DEBUG) {
    await page.addInitScript(() => localStorage.setItem("mtDebug", "1"));
    page.on("console", (m) => console.log("   [console]", m.text().slice(0, 300)));
  }
  try {
    await page.goto(BASE + c.route);
    if (c.url) {
      await page.fill("[data-testid=url]", c.url);
      await page.click("[data-testid=analyze]");
      await page.waitForSelector(c.noRun ? (c.wait ?? "[data-testid=link-info]") : "[data-testid=link-info]", { timeout: 30000 });
      if (!c.noRun) await page.waitForFunction(() => !document.querySelector("[data-testid=run]")?.hasAttribute("disabled"), null, { timeout: 30000 });
    } else if (c.files.length) {
      await page.locator("[data-testid=file-input]").first().setInputFiles(c.files.map(fx));
      if (c.waitInfo !== false) await page.waitForSelector("[data-testid=media-info]", { timeout: 90000 });
    }
    if (c.setup) await c.setup(page);
    if (c.wait && !c.url) await page.waitForSelector(c.wait, { timeout: 90000 });
    if (c.fill) { await page.fill(c.fill[0], c.fill[1]); }
    if (!c.noRun) {
      await page.click("[data-testid=run]");
      await page.waitForSelector("[data-testid=done], [data-testid=results], [role=alert]:not(#__next-route-announcer__)", { timeout: c.timeout ?? 180000 });
      const alert = await page.$("[role=alert]:not(#__next-route-announcer__)");
      if (alert) throw new Error("Erro na interface: " + (await alert.textContent()));
    }
    const saved = [];
    if (c.exportBtn) {
      const [d] = await Promise.all([page.waitForEvent("download"), page.click(c.exportBtn)]);
      const f = join(dir, d.suggestedFilename()); await d.saveAs(f); saved.push(f);
    } else if (c.count) {
      const btns = await page.$$("[data-testid=download]");
      for (const b of btns) {
        const [d] = await Promise.all([page.waitForEvent("download"), b.click()]);
        const f = join(dir, d.suggestedFilename()); await d.saveAs(f); saved.push(f);
      }
    }
    if (c.after) await c.after(page);
    if (c.exportAfter) {
      const [d] = await Promise.all([page.waitForEvent("download"), page.click(c.exportAfter)]);
      const f = join(dir, d.suggestedFilename()); await d.saveAs(f); saved.push(f);
    }
    assert(saved.length === c.count, `esperado ${c.count} arquivo(s), obtido ${saved.length}`);
    if (c.check) await c.check(saved);
    if (errors.length) throw new Error("Erros de JS: " + errors.join(" | "));
    return { ok: true, files: saved.length };
  } catch (e) {
    await page.screenshot({ path: join(dir, "falha.png"), fullPage: true }).catch(() => undefined);
    return { ok: false, error: e.message.split("\n")[0] };
  } finally { await ctx.close(); }
}

const srv = await startFixtureServer();
// Chromium completo (não o headless-shell): erros de WASM viram exceções, como num navegador real
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chromium" });
let pass = 0, fail = 0;
const t0 = Date.now();
for (const c of cases.filter((x) => !filter || x.route.includes(filter) || x.name.includes(filter))) {
  const t = Date.now();
  const r = await runCase(browser, c);
  const s = ((Date.now() - t) / 1000).toFixed(1);
  if (r.ok) { pass++; console.log(`✔ ${c.route} — ${c.name} (${s}s)`); }
  else { fail++; console.log(`✘ ${c.route} — ${c.name} (${s}s): ${r.error}`); }
}
await browser.close();
srv.close();
console.log(`\n${pass} passaram, ${fail} falharam em ${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(fail ? 1 : 0);
