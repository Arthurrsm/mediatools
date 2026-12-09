import { test } from "node:test";
import assert from "node:assert/strict";
import { checkUrl, detectPlatform, youtubeId } from "../../src/lib/link/url.ts";

test("aceita links públicos http/https", () => {
  assert.ok(checkUrl("https://example.com/v.mp4").ok);
  assert.ok(checkUrl("http://cdn.example.org/a/b.m3u8?x=1").ok);
});

test("rejeita esquemas, credenciais, portas e hosts internos", () => {
  for (const u of ["file:///etc/passwd", "ftp://a.com/x", "javascript:alert(1)", "https://user:pw@a.com/", "https://a.com:8080/", "http://localhost/", "http://intranet/", "http://srv.local/", "gopher://a.com"]) {
    assert.equal(checkUrl(u).ok, false, u);
  }
});

test("detecta YouTube e Vimeo", () => {
  assert.equal(detectPlatform(new URL("https://youtu.be/abc123xyz")), "youtube");
  assert.equal(detectPlatform(new URL("https://m.youtube.com/watch?v=abc")), "youtube");
  assert.equal(detectPlatform(new URL("https://vimeo.com/123")), "vimeo");
  assert.equal(youtubeId(new URL("https://www.youtube.com/shorts/AbCdEf12345")), "AbCdEf12345");
  assert.equal(youtubeId(new URL("https://youtu.be/AbCdEf12345?t=3")), "AbCdEf12345");
});
