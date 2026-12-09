import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSubtitles, serializeSubtitles, shiftCues, parseTime, validateCues } from "../../src/lib/subtitles/index.ts";
import { segmentsToCues } from "../../src/lib/subtitles/segment.ts";

const srt = "1\r\n00:00:01,000 --> 00:00:03,000\r\nOlá mundo\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,500\r\nSegunda <i>linha</i>\r\n";

test("parseTime", () => {
  assert.equal(parseTime("00:01:02,500"), 62.5);
  assert.equal(parseTime("01:02.5"), 62.5);
  assert.equal(parseTime("1:02:03.45"), 3723.45);
  assert.ok(Number.isNaN(parseTime("abc")));
});

test("SRT → VTT → SRT ida e volta", () => {
  const { cues, format } = parseSubtitles(srt, "a.srt");
  assert.equal(format, "srt");
  assert.equal(cues.length, 2);
  const vtt = serializeSubtitles(cues, "vtt");
  assert.match(vtt, /^WEBVTT/);
  const back = parseSubtitles(vtt).cues;
  assert.deepEqual(back, cues);
});

test("ASS lê e escreve com itálico e quebras", () => {
  const { cues } = parseSubtitles(srt);
  const ass = serializeSubtitles(cues, "ass");
  assert.match(ass, /Dialogue: 0,0:00:04\.00,0:00:06\.50,Default,,0,0,0,,Segunda \{\\i1\}linha\{\\i0\}/);
  const parsed = parseSubtitles(ass).cues;
  assert.equal(parsed[1].text, "Segunda linha");
  assert.equal(parsed[1].end, 6.5);
});

test("SBV, LRC, JSON e TXT", () => {
  const { cues } = parseSubtitles(srt);
  for (const f of ["sbv", "lrc", "json"]) {
    const out = serializeSubtitles(cues, f);
    const back = parseSubtitles(out, `x.${f}`);
    assert.equal(back.format, f, f);
    assert.equal(back.cues[0].start, 1, f);
  }
  assert.equal(serializeSubtitles(cues, "txt"), "Olá mundo\nSegunda linha\n");
});

test("deslocamento e correção de FPS", () => {
  const { cues } = parseSubtitles(srt);
  const s = shiftCues(cues, 1.5);
  assert.equal(s[0].start, 2.5);
  const f = shiftCues(cues, 0, 25 / 23.976);
  assert.ok(Math.abs(f[1].end - 6.5 * (25 / 23.976)) < 1e-9);
});

test("validação detecta sobreposição", () => {
  assert.equal(validateCues([{ start: 0, end: 2, text: "a" }, { start: 1, end: 3, text: "b" }]).length, 1);
});

test("segmentos de transcrição viram blocos legíveis", () => {
  const long = "palavra ".repeat(40).trim();
  const cues = segmentsToCues([{ start: 0, end: 20, text: long }], 84, 42);
  assert.ok(cues.length >= 3);
  assert.ok(cues.every((c) => c.text.replace("\n", " ").length <= 84));
  assert.ok(Math.abs(cues.at(-1).end - 20) < 1e-6);
});
