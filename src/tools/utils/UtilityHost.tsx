"use client";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";

/** Carrega só o módulo da ferramenta pedida (texto, códigos, geradores ou calculadoras). */
const loading = () => <div className="h-64 animate-pulse rounded-card border border-border bg-surface" aria-label="Carregando" />;
type Mod = Record<string, ComponentType>;
const from = (load: () => Promise<Mod>, name: string) => dynamic(() => load().then((m) => m[name]), { ssr: false, loading });
const T = () => import("./text") as unknown as Promise<Mod>;
const C = () => import("./codes") as unknown as Promise<Mod>;
const G = () => import("./generators") as unknown as Promise<Mod>;
const K = () => import("./calc") as unknown as Promise<Mod>;

const map: Record<string, ComponentType> = {
  "contador-de-caracteres": from(T, "CharCounter"),
  "localizar-e-substituir": from(T, "FindReplace"),
  "maiusculas-e-minusculas": from(T, "CaseConverter"),
  "texto-invertido": from(T, "ReverseText"),
  "texto-de-cabeca-para-baixo": from(T, "UpsideDown"),
  "letras-diferentes": from(T, "FancyText"),
  "remover-acentos": from(T, "RemoveAccents"),
  "remover-linhas-duplicadas": from(T, "RemoveDuplicateLines"),
  "ordenar-linhas": from(T, "SortLines"),
  "limpar-texto": from(T, "CleanText"),
  "editar-linhas": from(T, "EditLines"),
  "comparar-textos": from(T, "CompareTexts"),
  "gerador-de-lorem-ipsum": from(T, "LoremIpsum"),
  "codigo-binario": from(C, "BinaryCode"),
  "codigo-morse": from(C, "MorseCode"),
  "base64": from(C, "Base64Tool"),
  "codificar-url": from(C, "UrlEncode"),
  "gerador-de-hash": from(C, "HashGenerator"),
  "cifras": from(C, "Ciphers"),
  "conversor-de-bases": from(C, "NumberBases"),
  "numeros-romanos": from(C, "RomanNumerals"),
  "numero-por-extenso": from(C, "NumberToWords"),
  "entidades-html": from(C, "HtmlEntities"),
  "formatador-json": from(C, "JsonFormatter"),
  "gerador-de-qr-code": from(G, "QrGenerator"),
  "leitor-de-qr-code": from(G, "QrReader"),
  "gerador-de-codigo-de-barras": from(G, "BarcodeGenerator"),
  "gerador-de-senha": from(G, "PasswordGenerator"),
  "gerador-de-cpf": from(G, "CpfGenerator"),
  "gerador-de-cnpj": from(G, "CnpjGenerator"),
  "validador-de-cpf-e-cnpj": from(G, "CpfCnpjValidator"),
  "gerador-de-documentos": from(G, "DocumentGenerator"),
  "gerador-de-pessoas": from(G, "PersonGenerator"),
  "gerador-de-cartao-de-credito": from(G, "CardGenerator"),
  "sorteador": from(G, "RandomPicker"),
  "gerador-de-uuid": from(G, "UuidGenerator"),
  "link-do-whatsapp": from(G, "WhatsappLink"),
  "gerador-de-cores": from(G, "ColorTool"),
  "calculadora-de-porcentagem": from(K, "PercentCalculator"),
  "regra-de-tres": from(K, "RuleOfThree"),
  "calculadora-de-idade": from(K, "AgeCalculator"),
  "calculadora-de-datas": from(K, "DateCalculator"),
  "calculadora-de-horas": from(K, "HoursCalculator"),
  "calculadora-de-imc": from(K, "BmiCalculator"),
  "calculadora-de-juros": from(K, "InterestCalculator"),
  "conversor-de-unidades": from(K, "UnitConverter"),
  "consulta-cep": from(K, "CepLookup"),
  "conversor-de-moedas": from(K, "CurrencyConverter"),
  "cronometro": from(K, "StopwatchTimer"),
  "bloco-de-notas": from(K, "Notepad"),
};

export const utilityIds = Object.keys(map);

export default function UtilityHost({ id }: { id: string }) {
  const C = map[id];
  return C ? <C /> : <p>Ferramenta não encontrada.</p>;
}
