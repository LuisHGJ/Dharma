import { settingsApi } from "@/lib/api"

// Chave na tabela `settings` onde a lista de palavras salvas é guardada em JSON.
export const PRESETS_KEY = "text-tool-presets"

// Variantes acentuadas aceitas para cada letra base, para comparar
// "Concluidos" com "concluídos" sem exigir o acento na lista.
const ACCENT_VARIANTS: Record<string, string> = {
  a: "aáàâãä",
  e: "eéèêë",
  i: "iíìîï",
  o: "oóòôõö",
  u: "uúùûü",
  c: "cç",
  n: "nñ",
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function phrasePattern(phrase: string): string {
  return phrase
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split("")
    .map((char) => {
      const variants = ACCENT_VARIANTS[char.toLowerCase()]
      return variants ? `[${variants}]` : escapeRegExp(char)
    })
    .join("")
}

export function normalizeTerm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim()
}

export function parsePhrases(raw: string): string[] {
  const seen = new Set<string>()
  const phrases: string[] = []
  for (const part of raw.split(";")) {
    const cleaned = part.trim().replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, "").trim()
    if (!cleaned) continue
    const key = normalizeTerm(cleaned)
    if (seen.has(key)) continue
    seen.add(key)
    phrases.push(cleaned)
  }
  return phrases
}

export function serializePhrases(terms: string[]): string {
  return terms.map((term) => `"${term}"`).join("; ")
}

export function removePhrases(text: string, phrases: string[]): { result: string; removed: number } {
  if (phrases.length === 0) return { result: text, removed: 0 }

  let working = text.replace(/\r\n/g, "\n")
  let removed = 0
  for (const phrase of phrases) {
    const regex = new RegExp(phrasePattern(phrase), "gi")
    working = working.replace(regex, () => {
      removed += 1
      return ""
    })
  }

  const lines = working
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .filter((line) => line.length > 0)

  return { result: lines.join("\n"), removed }
}

const isValidPreset = (item: unknown): item is string =>
  typeof item === "string" && item.trim().length > 0

// Lê a lista de palavras salvas na tabela `settings`; falha de API devolve lista vazia.
export async function readPresets(): Promise<string[]> {
  try {
    const res = await settingsApi.get(PRESETS_KEY)
    if (!res.value) return []
    const parsed: unknown = JSON.parse(res.value)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isValidPreset)
  } catch {
    return []
  }
}
