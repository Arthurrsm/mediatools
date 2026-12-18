export type CategoryId = "files" | "link" | "video" | "audio" | "subtitles" | "image" | "media" | "text" | "codes" | "generators" | "calc";

/** Classificação de viabilidade (matriz exigida no planejamento). */
export type Viability =
  | "full" // Totalmente viável gratuitamente
  | "limited" // Viável com limitações
  | "heavy" // Dependente de processamento local mais pesado
  | "unviable"; // Não viável nas condições atuais

export interface ToolDef {
  id: string;
  route: string;
  category: CategoryId;
  title: string;
  /** Título curto para cards e menus */
  short: string;
  description: string;
  keywords: string[];
  icon: string; // nome de ícone lucide (ver components/ui/Icon)
  viability: Viability;
  /** Motor utilizado (exibido na página e na documentação) */
  engine: string;
  /** Limitação conhecida exibida na página (transparência) */
  limitation?: string;
  popular?: boolean;
  related: string[];
}

export interface CategoryDef {
  id: CategoryId;
  /** Categorias agrupadas num único menu do cabeçalho (ex.: "Utilitários") */
  group?: "utilities";
  /** Rótulo curto para o menu do cabeçalho. */
  nav?: string;
  title: string;
  description: string;
  icon: string;
}
