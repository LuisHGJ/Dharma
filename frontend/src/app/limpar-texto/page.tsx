"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, Copy, Eraser, ListChecks, Minus, Plus, Trash2, X } from "lucide-react"
import { settingsApi } from "@/lib/api"
import { useEscape } from "@/lib/useEscape"
import { PRESETS_KEY, normalizeTerm, parsePhrases, removePhrases, serializePhrases } from "@/lib/textClean"

export default function LimparTextoPage() {
  const [text, setText] = useState("")
  const [phrasesInput, setPhrasesInput] = useState("")
  const [copied, setCopied] = useState(false)
  const [presets, setPresets] = useState<string[]>([])
  const [newPreset, setNewPreset] = useState("")
  const [presetError, setPresetError] = useState<string | null>(null)
  const [showPresets, setShowPresets] = useState(false)

  useEscape(() => setShowPresets(false), showPresets)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [dashLines, setDashLines] = useState(false)

  const phrases = useMemo(() => parsePhrases(phrasesInput), [phrasesInput])
  const { result, removed } = useMemo(() => removePhrases(text, phrases), [text, phrases])
  const activeTerms = useMemo(() => new Set(phrases.map(normalizeTerm)), [phrases])
  const allSelected = presets.length > 0 && presets.every((preset) => activeTerms.has(normalizeTerm(preset)))
  // Traço opcional no início de cada linha do resultado.
  const output = useMemo(() => {
    if (!dashLines) return result
    return result
      .split("\n")
      .map((line) => `-${line}`)
      .join("\n")
  }, [result, dashLines])

  useEffect(() => {
    let active = true
    settingsApi
      .get(PRESETS_KEY)
      .then((res) => {
        if (!active || !res.value) return
        try {
          const parsed: unknown = JSON.parse(res.value)
          if (Array.isArray(parsed)) {
            setPresets(parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0))
          }
        } catch {
          // valor salvo não é uma lista válida: começa vazio
        }
      })
      .catch(() => {
        // API indisponível: segue apenas com o estado local
      })
    return () => {
      active = false
    }
  }, [])

  const persistPresets = async (next: string[]) => {
    setPresets(next)
    try {
      await settingsApi.set(PRESETS_KEY, JSON.stringify(next))
    } catch {
      // falha ao salvar não bloqueia o uso da página
    }
  }

  const handleAddPreset = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = newPreset.trim()
    if (!name) return
    if (presets.some((preset) => normalizeTerm(preset) === normalizeTerm(name))) {
      setPresetError("Essa palavra já está salva.")
      return
    }
    setPresetError(null)
    setNewPreset("")
    await persistPresets([...presets, name])
  }

  const handleRemovePreset = async (preset: string) => {
    setConfirmDelete(null)
    await persistPresets(presets.filter((item) => item !== preset))
  }

  const handleToggleAll = () => {
    const terms = parsePhrases(phrasesInput)
    if (allSelected) {
      const keys = new Set(presets.map(normalizeTerm))
      setPhrasesInput(serializePhrases(terms.filter((term) => !keys.has(normalizeTerm(term)))))
      return
    }
    const seen = new Set(terms.map(normalizeTerm))
    const next = [...terms]
    for (const preset of presets) {
      const key = normalizeTerm(preset)
      if (seen.has(key)) continue
      seen.add(key)
      next.push(preset)
    }
    setPhrasesInput(serializePhrases(next))
  }

  const handleTogglePreset = (preset: string) => {
    const terms = parsePhrases(phrasesInput)
    const key = normalizeTerm(preset)
    const isActive = terms.some((term) => normalizeTerm(term) === key)
    const next = isActive ? terms.filter((term) => normalizeTerm(term) !== key) : [...terms, preset]
    setPhrasesInput(serializePhrases(next))
  }

  const handleCopy = async () => {
    if (!output) return
    try {
      await navigator.clipboard.writeText(output)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="text-tool-page">
      <header className="text-tool-header">
        <div className="text-tool-header-left">
          <Eraser size={24} />
          <h1>Limpar texto</h1>
        </div>
      </header>

      <div className="text-tool-field">
        <div className="text-tool-field-header">
          <label className="text-tool-label" htmlFor="phrases-input">
            Palavras ou frases para remover
          </label>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setShowPresets(true)}>
            <ListChecks size={14} />
            Palavras salvas
          </button>
        </div>
        <input
          id="phrases-input"
          className="text-tool-input"
          value={phrasesInput}
          onChange={(e) => setPhrasesInput(e.target.value)}
          placeholder={'"Luis Henrique"; "0%"; "Excluir concluídos"'}
        />
        <span className="text-tool-hint">
          Separe com ponto e vírgula e coloque cada termo entre aspas duplas.
          {phrases.length > 0 && ` ${phrases.length} termo${phrases.length === 1 ? "" : "s"} reconhecido${phrases.length === 1 ? "" : "s"}.`}
        </span>
      </div>

      <div className="text-tool-grid">
        <div className="text-tool-panel">
          <div className="text-tool-panel-header">
            <span className="text-tool-panel-title">Texto original</span>
          </div>
          <textarea
            className="text-tool-textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Cole aqui o texto..."
          />
        </div>

        <div className="text-tool-panel">
          <div className="text-tool-panel-header">
            <span className="text-tool-panel-title">Resultado</span>
            <div className="text-tool-panel-actions">
              <button
                type="button"
                className={`btn-secondary btn-sm${dashLines ? " active" : ""}`}
                onClick={() => setDashLines((value) => !value)}
                disabled={!result}
                title="Adiciona um traço no início de cada linha"
              >
                <Minus size={14} />
                Traços
              </button>
              <button className="btn-secondary btn-sm" onClick={handleCopy} disabled={!output}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copiado" : "Copiar"}
              </button>
            </div>
          </div>
          <textarea
            className="text-tool-textarea"
            value={output}
            readOnly
            placeholder="O resultado aparece aqui..."
          />
          <span className="text-tool-hint">
            {phrases.length === 0
              ? "Adicione termos para remover."
              : `${removed} ocorrência${removed === 1 ? "" : "s"} removida${removed === 1 ? "" : "s"}. Linhas vazias são descartadas.`}
          </span>
        </div>
      </div>

      {showPresets && (
        <div className="modal-overlay">
          <div className="modal songs-form-modal text-tool-presets-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Palavras salvas</h2>
              <button className="btn-icon" onClick={() => setShowPresets(false)}>
                <span>&times;</span>
              </button>
            </div>
            <div className="modal-body">
              <span className="text-tool-hint">
                Marque as palavras que deseja remover. Elas entram no campo de termos e podem ser
                desmarcadas a qualquer momento.
              </span>
              <form className="text-tool-preset-form" onSubmit={handleAddPreset}>
                <input
                  className="text-tool-input"
                  value={newPreset}
                  onChange={(e) => {
                    setNewPreset(e.target.value)
                    setPresetError(null)
                  }}
                  placeholder="Cadastrar uma palavra ou frase..."
                />
                <button type="submit" className="btn-primary btn-sm">
                  <Plus size={14} />
                  Salvar
                </button>
              </form>
              {presetError && <span className="text-tool-error">{presetError}</span>}
              {presets.length > 0 && (
                <div className="text-tool-preset-toolbar">
                  <span className="text-tool-hint">
                    {presets.length} palavra{presets.length === 1 ? "" : "s"} salva{presets.length === 1 ? "" : "s"}
                  </span>
                  <button type="button" className="btn-secondary btn-sm" onClick={handleToggleAll}>
                    <ListChecks size={14} />
                    {allSelected ? "Desmarcar todas" : "Selecionar todas"}
                  </button>
                </div>
              )}
              {presets.length > 0 ? (
                <div className="text-tool-preset-list">
                  {presets.map((preset) => {
                    const checked = activeTerms.has(normalizeTerm(preset))
                    return (
                      <div key={preset} className={`text-tool-preset${checked ? " selected" : ""}`}>
                        <label className="text-tool-preset-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleTogglePreset(preset)}
                          />
                          <span>{preset}</span>
                        </label>
                        {confirmDelete === preset ? (
                          <span className="text-tool-preset-confirm">
                            <button
                              type="button"
                              className="btn-icon text-tool-danger"
                              title="Confirmar exclusão"
                              onClick={() => handleRemovePreset(preset)}
                            >
                              <Check size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Cancelar"
                              onClick={() => setConfirmDelete(null)}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn-icon btn-danger"
                            title="Remover palavra salva"
                            onClick={() => setConfirmDelete(preset)}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <span className="text-tool-hint">Nenhuma palavra salva ainda.</span>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowPresets(false)}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
