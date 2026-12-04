"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, Copy, Minus, Wand2 } from "lucide-react"
import { Script, scriptsApi } from "@/lib/api"
import { AppLoader, AppLoadError } from "@/app/components/AppStatus"
import { readPresets, removePhrases } from "@/lib/textClean"

// `YYYY-MM-DD` (valor do input de data) para `DD/MM/YYYY`.
function formatDate(value: string): string {
  const [year, month, day] = value.split("-")
  if (!year || !month || !day) return value
  return `${day}/${month}/${year}`
}

// Soma dias a uma data `YYYY-MM-DD` usando UTC, para não deslocar o dia pelo fuso.
function addDays(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number)
  if (!year || !month || !day) return value
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

// Monta o texto do período a partir das datas de início e fim da quinzena.
function formatPeriod(start: string, end: string): string {
  if (start && end) return `${formatDate(start)} a ${formatDate(end)}`
  if (start) return `a partir de ${formatDate(start)}`
  if (end) return `até ${formatDate(end)}`
  return ""
}

function addDashes(text: string): string {
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => `-${line}`)
    .join("\n")
}

export default function RelatorioGtPage() {
  const [scripts, setScripts] = useState<Script[]>([])
  const [presets, setPresets] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [scriptId, setScriptId] = useState("")
  const [stepId, setStepId] = useState("")
  const [rawText, setRawText] = useState("")
  const [periodStart, setPeriodStart] = useState("")
  const [periodEnd, setPeriodEnd] = useState("")
  const [datePosition, setDatePosition] = useState<"start" | "end">("start")
  const [dashLines, setDashLines] = useState(false)
  const [copied, setCopied] = useState(false)

  const fetchData = async () => {
    try {
      const [scriptList, presetList] = await Promise.all([scriptsApi.list(), readPresets()])
      setScripts(scriptList)
      setPresets(presetList)
      // Por padrão já vem o relatório quinzenal; se não existir, o primeiro script.
      const initial =
        scriptList.find((item) => /relat[oó]rio/i.test(item.name)) ?? scriptList[0]
      if (initial) {
        setScriptId(initial.id)
        setStepId(initial.steps[0]?.id ?? "")
      }
      setLoadError(false)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  const selectedScript = scripts.find((script) => script.id === scriptId)
  const selectedStep = selectedScript?.steps.find((step) => step.id === stepId)

  const { result, removed } = useMemo(() => removePhrases(rawText, presets), [rawText, presets])

  const output = useMemo(() => {
    const prompt = selectedStep?.text.trim() ?? ""
    const body = result.trim() ? (dashLines ? addDashes(result) : result.trim()) : ""
    const period = formatPeriod(periodStart, periodEnd)
    const dateLine = period ? `Data: ${period}` : ""
    const parts = [prompt, body].filter(Boolean)
    if (dateLine) {
      if (datePosition === "start") parts.unshift(dateLine)
      else parts.push(dateLine)
    }
    return parts.join("\n\n")
  }, [selectedStep, result, dashLines, periodStart, periodEnd, datePosition])

  // O fim da quinzena acompanha o início (15 dias, contando o primeiro).
  const handlePeriodStartChange = (value: string) => {
    setPeriodStart(value)
    if (value) setPeriodEnd(addDays(value, 14))
  }

  const handleScriptChange = (id: string) => {
    setScriptId(id)
    const script = scripts.find((item) => item.id === id)
    setStepId(script?.steps[0]?.id ?? "")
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

  if (loading) {
    return (
      <div className="text-tool-page">
        <AppLoader />
      </div>
    )
  }
  if (loadError) {
    return (
      <div className="text-tool-page">
        <AppLoadError
          onRetry={() => {
            setLoadError(false)
            setLoading(true)
            fetchData()
          }}
        />
      </div>
    )
  }

  return (
    <div className="text-tool-page">
      <header className="text-tool-header">
        <div className="text-tool-header-left">
          <Wand2 size={24} />
          <h1>Relatório GT</h1>
        </div>
      </header>

      <div className="automation-config">
        <div className="automation-config-field">
          <label className="text-tool-label" htmlFor="automation-script">
            Script
          </label>
          <select
            id="automation-script"
            className="text-tool-select"
            value={scriptId}
            onChange={(e) => handleScriptChange(e.target.value)}
            disabled={scripts.length === 0}
          >
            {scripts.length === 0 && <option value="">Nenhum script cadastrado</option>}
            {scripts.map((script) => (
              <option key={script.id} value={script.id}>
                {script.name}
              </option>
            ))}
          </select>
        </div>

        <div className="automation-config-field">
          <label className="text-tool-label" htmlFor="automation-step">
            Passo do prompt
          </label>
          <select
            id="automation-step"
            className="text-tool-select"
            value={stepId}
            onChange={(e) => setStepId(e.target.value)}
            disabled={!selectedScript || selectedScript.steps.length === 0}
          >
            {selectedScript?.steps.length ? null : <option value="">Nenhum passo</option>}
            {selectedScript?.steps.map((step, index) => (
              <option key={step.id} value={step.id}>
                {`Passo ${index + 1} — ${step.text.slice(0, 60)}${step.text.length > 60 ? "..." : ""}`}
              </option>
            ))}
          </select>
        </div>

        <div className="automation-config-field">
          <label className="text-tool-label" htmlFor="automation-period-start">
            Início da quinzena
          </label>
          <input
            id="automation-period-start"
            type="date"
            className="text-tool-input"
            value={periodStart}
            max={periodEnd || undefined}
            onChange={(e) => handlePeriodStartChange(e.target.value)}
          />
        </div>

        <div className="automation-config-field">
          <label className="text-tool-label" htmlFor="automation-period-end">
            Fim da quinzena
          </label>
          <input
            id="automation-period-end"
            type="date"
            className="text-tool-input"
            value={periodEnd}
            min={periodStart || undefined}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
        </div>

        <div className="automation-config-field">
          <label className="text-tool-label" htmlFor="automation-date-position">
            Posição do período
          </label>
          <select
            id="automation-date-position"
            className="text-tool-select"
            value={datePosition}
            onChange={(e) => setDatePosition(e.target.value as "start" | "end")}
          >
            <option value="start">No começo do prompt</option>
            <option value="end">No fim do prompt</option>
          </select>
        </div>
      </div>

      <span className="text-tool-hint automation-hint">
        {presets.length === 0
          ? "Nenhuma palavra salva ainda. Cadastre em Limpar texto para que elas sejam removidas automaticamente."
          : `${presets.length} palavra${presets.length === 1 ? "" : "s"} salva${presets.length === 1 ? "" : "s"} aplicada${presets.length === 1 ? "" : "s"} automaticamente.`}
      </span>

      <div className="text-tool-grid">
        <div className="text-tool-panel">
          <div className="text-tool-panel-header">
            <span className="text-tool-panel-title">Atividades (cole o bloco aqui)</span>
          </div>
          <textarea
            className="text-tool-textarea"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Cole aqui o bloco copiado do sistema..."
          />
          <span className="text-tool-hint">
            {removed} ocorrência{removed === 1 ? "" : "s"} removida{removed === 1 ? "" : "s"}. Linhas vazias são descartadas.
          </span>
        </div>

        <div className="text-tool-panel">
          <div className="text-tool-panel-header">
            <span className="text-tool-panel-title">Prompt para o Claude</span>
            <div className="text-tool-panel-actions">
              <button
                type="button"
                className={`btn-secondary btn-sm${dashLines ? " active" : ""}`}
                onClick={() => setDashLines((value) => !value)}
                disabled={!result.trim()}
                title="Adiciona um traço no início de cada linha das atividades"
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
            placeholder="Selecione o script, cole as atividades e escolha a data para montar o prompt..."
          />
          <span className="text-tool-hint">
            O prompt do script vem primeiro e as atividades limpas em seguida; o período da quinzena entra conforme a posição escolhida acima.
          </span>
        </div>
      </div>
    </div>
  )
}
