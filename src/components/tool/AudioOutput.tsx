"use client";
import { Field, Select } from "@/components/ui/Fields";
import { audioFormats, losslessAudio, type AudioFormat } from "@/lib/engine/presets";

export const bitrates = [32, 48, 64, 96, 128, 160, 192, 256, 320].map((v) => ({ value: v, label: `${v} kb/s` }));

/** Seletor reutilizável de formato + bitrate de áudio. */
export function AudioOutput({ format, setFormat, bitrate, setBitrate, disabled, formats = audioFormats }: {
  format: AudioFormat; setFormat: (f: AudioFormat) => void; bitrate: number; setBitrate: (b: number) => void; disabled?: boolean;
  formats?: { value: AudioFormat; label: string }[];
}) {
  return (
    <>
      <Field label="Formato de saída" htmlFor="afmt"><Select id="afmt" value={format} onChange={setFormat} options={formats} disabled={disabled} /></Field>
      <Field label="Bitrate" htmlFor="abr" hint={losslessAudio.has(format) ? "Formato sem perdas: o bitrate não se aplica." : "Maior bitrate = melhor qualidade e arquivo maior."}>
        <Select id="abr" value={bitrate} onChange={setBitrate} options={bitrates} disabled={disabled || losslessAudio.has(format)} />
      </Field>
    </>
  );
}
