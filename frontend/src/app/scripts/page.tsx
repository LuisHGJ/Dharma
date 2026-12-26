"use client"

import { useState, useEffect, useRef } from "react"
import { Plus, Copy, Trash2, Check, Pencil, FileText, ChevronDown, ChevronRight } from "lucide-react"
import { scriptsApi, Script, ScriptStep } from "@/lib/api"
import { AppLoadError, ListSkeleton } from "@/app/components/AppStatus"
import ConfirmModal from "@/app/components/ConfirmModal"
import Toast from "@/app/components/Toast"

export default function ScriptsPage() {
  const [scripts, setScripts] = useState<Script[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [copiedStepId, setCopiedStepId] = useState<string | null>(null)
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ type: "script" | "step"; id: string; name?: string } | null>(null)

  // criação de script
  const [newScriptName, setNewScriptName] = useState("")
  const [creatingScript, setCreatingScript] = useState(false)

  // edição de nome de script
  const [editingScriptId, setEditingScriptId] = useState<string | null>(null)
  const [editingScriptName, setEditingScriptName] = useState("")

  // adição de passo
  const [addingStepTo, setAddingStepTo] = useState<string | null>(null)
  const [newStepText, setNewStepText] = useState("")

  // edição de passo
  const [editingStepId, setEditingStepId] = useState<string | null>(null)
  const [editingStepText, setEditingStepText] = useState("")

  const newScriptInputRef = useRef<HTMLInputElement>(null)
  const newStepInputRef = useRef<HTMLTextAreaElement>(null)

  const fetchScripts = async () => {
    try {
      const data = await scriptsApi.list()
      setScripts(data)
      setLoadError(false)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchScripts()
  }, [])

  // abre o script indicado pela busca global (?script=<id>)
  useEffect(() => {
    const scriptId = new URLSearchParams(window.location.search).get("script")
    if (!scriptId) return
    setExpandedIds((prev) => {
      const next = new Set(prev)
      next.add(scriptId)
      return next
    })
    window.history.replaceState({}, "", window.location.pathname)
  }, [])

  useEffect(() => {
    if (addingStepTo) newStepInputRef.current?.focus()
  }, [addingStepTo])

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleCopyStep = async (step: ScriptStep) => {
    try {
      await navigator.clipboard.writeText(step.text)
      setCopiedStepId(step.id)
      setTimeout(() => setCopiedStepId(null), 1500)
    } catch {
      setToast({ message: "Não foi possível copiar", type: "error" })
    }
  }

  // Script CRUD
  const handleCreateScript = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newScriptName.trim()) return
    try {
      const created = await scriptsApi.create({ name: newScriptName.trim() })
      setScripts((prev) => [...prev, created])
      setExpandedIds((prev) => {
        const next = new Set(prev)
        next.add(created.id)
        return next
      })
      setNewScriptName("")
      setCreatingScript(false)
    } catch {
      setToast({ message: "Erro ao criar script", type: "error" })
    }
  }

  const handleSaveScriptName = async (script: Script) => {
    const trimmed = editingScriptName.trim()
    if (!trimmed || trimmed === script.name) {
      setEditingScriptId(null)
      return
    }
    try {
      const updated = await scriptsApi.update(script.id, { name: trimmed })
      setScripts((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
    } catch {
      setToast({ message: "Erro ao renomear script", type: "error" })
    } finally {
      setEditingScriptId(null)
    }
  }

  const handleDeleteScript = async () => {
    if (!confirmDelete || confirmDelete.type !== "script") return
    try {
      await scriptsApi.delete(confirmDelete.id)
      setScripts((prev) => prev.filter((s) => s.id !== confirmDelete.id))
    } catch {
      setToast({ message: "Erro ao deletar script", type: "error" })
    } finally {
      setConfirmDelete(null)
    }
  }

  // Step CRUD
  const handleCreateStep = async (e: React.FormEvent, scriptId: string) => {
    e.preventDefault()
    if (!newStepText.trim()) return
    try {
      const step = await scriptsApi.createStep(scriptId, { text: newStepText.trim() })
      setScripts((prev) =>
        prev.map((s) => (s.id === scriptId ? { ...s, steps: [...s.steps, step] } : s))
      )
      setNewStepText("")
      newStepInputRef.current?.focus()
    } catch {
      setToast({ message: "Erro ao adicionar passo", type: "error" })
    }
  }

  const handleSaveStepText = async (step: ScriptStep) => {
    const trimmed = editingStepText.trim()
    if (!trimmed || trimmed === step.text) {
      setEditingStepId(null)
      return
    }
    try {
      const updated = await scriptsApi.updateStep(step.id, { text: trimmed })
      setScripts((prev) =>
        prev.map((s) => ({
          ...s,
          steps: s.steps.map((st) => (st.id === updated.id ? updated : st)),
        }))
      )
    } catch {
      setToast({ message: "Erro ao editar passo", type: "error" })
    } finally {
      setEditingStepId(null)
    }
  }

  const handleDeleteStep = async () => {
    if (!confirmDelete || confirmDelete.type !== "step") return
    try {
      await scriptsApi.deleteStep(confirmDelete.id)
      setScripts((prev) =>
        prev.map((s) => ({ ...s, steps: s.steps.filter((st) => st.id !== confirmDelete.id) }))
      )
    } catch {
      setToast({ message: "Erro ao deletar passo", type: "error" })
    } finally {
      setConfirmDelete(null)
    }
  }

  if (loading) return <div className="scripts-page"><ListSkeleton rows={5} columns={2} /></div>
  if (loadError) return <div className="scripts-page"><AppLoadError onRetry={() => { setLoadError(false); setLoading(true); fetchScripts() }} /></div>

  return (
    <div className="scripts-page">
      <div className="scripts-header">
        <div className="scripts-header-left">
          <FileText size={22} />
          <h1>Scripts</h1>
        </div>
        <button
          className="btn-primary"
          onClick={() => { setCreatingScript(true); setTimeout(() => newScriptInputRef.current?.focus(), 50) }}
        >
          <Plus size={16} />
          Novo script
        </button>
      </div>

      {creatingScript && (
        <form className="scripts-new-form" onSubmit={handleCreateScript}>
          <input
            ref={newScriptInputRef}
            value={newScriptName}
            onChange={(e) => setNewScriptName(e.target.value)}
            placeholder="Nome do script..."
            onKeyDown={(e) => { if (e.key === "Escape") { setCreatingScript(false); setNewScriptName("") } }}
          />
          <div className="scripts-new-form-actions">
            <button type="submit" className="btn-primary btn-sm">Criar</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => { setCreatingScript(false); setNewScriptName("") }}>Cancelar</button>
          </div>
        </form>
      )}

      {scripts.length === 0 && !creatingScript && (
        <div className="scripts-empty">
          <FileText size={32} />
          <p>Nenhum script ainda.</p>
          <span>Clique em "Novo script" para começar.</span>
        </div>
      )}

      <div className="scripts-list">
        {scripts.map((script) => {
          const expanded = expandedIds.has(script.id)
          const isEditingName = editingScriptId === script.id

          return (
            <div key={script.id} className="script-card">
              <div className="script-card-header" onClick={() => !isEditingName && toggleExpand(script.id)}>
                <span className="script-card-chevron">
                  {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </span>

                {isEditingName ? (
                  <input
                    className="script-name-input"
                    value={editingScriptName}
                    onChange={(e) => setEditingScriptName(e.target.value)}
                    onBlur={() => handleSaveScriptName(script)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveScriptName(script)
                      if (e.key === "Escape") setEditingScriptId(null)
                    }}
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span className="script-card-name">{script.name}</span>
                )}

                <span className="script-step-count">{script.steps.length} {script.steps.length === 1 ? "passo" : "passos"}</span>

                <div className="script-card-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    className="btn-icon"
                    title="Renomear"
                    onClick={() => { setEditingScriptId(script.id); setEditingScriptName(script.name) }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="btn-icon btn-danger"
                    title="Deletar script"
                    onClick={() => setConfirmDelete({ type: "script", id: script.id, name: script.name })}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="script-card-body">
                  {script.steps.length === 0 && addingStepTo !== script.id && (
                    <p className="script-steps-empty">Nenhum passo. Adicione o primeiro abaixo.</p>
                  )}

                  <ol className="script-steps-list">
                    {script.steps.map((step, idx) => (
                      <li key={step.id} className="script-step">
                        <span className="script-step-number">{idx + 1}</span>

                        {editingStepId === step.id ? (
                          <textarea
                            className="script-step-textarea"
                            value={editingStepText}
                            onChange={(e) => setEditingStepText(e.target.value)}
                            onBlur={() => handleSaveStepText(step)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSaveStepText(step) }
                              if (e.key === "Escape") setEditingStepId(null)
                            }}
                            autoFocus
                            rows={3}
                          />
                        ) : (
                          <span
                            className="script-step-text"
                            onDoubleClick={() => { setEditingStepId(step.id); setEditingStepText(step.text) }}
                          >
                            {step.text}
                          </span>
                        )}

                        <div className="script-step-actions">
                          <button
                            className={`btn-icon script-copy-btn${copiedStepId === step.id ? " copied" : ""}`}
                            title="Copiar"
                            onClick={() => handleCopyStep(step)}
                          >
                            {copiedStepId === step.id ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                          <button
                            className="btn-icon"
                            title="Editar"
                            onClick={() => { setEditingStepId(step.id); setEditingStepText(step.text) }}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            className="btn-icon btn-danger"
                            title="Deletar passo"
                            onClick={() => setConfirmDelete({ type: "step", id: step.id })}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>

                  {addingStepTo === script.id ? (
                    <form
                      className="script-add-step-form"
                      onSubmit={(e) => handleCreateStep(e, script.id)}
                    >
                      <textarea
                        ref={newStepInputRef}
                        value={newStepText}
                        onChange={(e) => setNewStepText(e.target.value)}
                        placeholder="Texto do passo..."
                        rows={3}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleCreateStep(e as unknown as React.FormEvent, script.id) }
                          if (e.key === "Escape") { setAddingStepTo(null); setNewStepText("") }
                        }}
                      />
                      <div className="script-add-step-actions">
                        <button type="submit" className="btn-primary btn-sm">Adicionar</button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => { setAddingStepTo(null); setNewStepText("") }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      className="script-add-step-btn"
                      onClick={() => setAddingStepTo(script.id)}
                    >
                      <Plus size={14} />
                      Adicionar passo
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {confirmDelete && (
        <ConfirmModal
          title={confirmDelete.type === "script" ? "Deletar script" : "Deletar passo"}
          message={
            confirmDelete.type === "script"
              ? `Tem certeza que deseja deletar o script "${confirmDelete.name}"? Todos os passos serão removidos.`
              : "Tem certeza que deseja deletar este passo?"
          }
          onConfirm={confirmDelete.type === "script" ? handleDeleteScript : handleDeleteStep}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
