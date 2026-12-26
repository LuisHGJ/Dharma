"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Briefcase, ExternalLink, Loader2, Plus, Search, Sparkles, Trash2, TrendingUp, X } from "lucide-react"
import {
  applicationsApi,
  API_URL,
  jobSearchApi,
  JobApplication,
  JobSearchResponse,
  JobSearchResult,
} from "@/lib/api"
import ConfirmModal from "../components/ConfirmModal"
import Toast from "../components/Toast"
import { ListSkeleton, AppLoadError } from "../components/AppStatus"

const UNDO_MS = 6000

// Etiquetas do repositório backend-br/vagas oferecidas na busca.
const SEARCH_LABELS = ["PJ", "Júnior", "Remoto"]

// Buscas prontas no Google (uma linha por vez): abrem o resultado em nova aba.
const GOOGLE_QUERIES = [
  { label: "Solides", query: "site:vagas.solides.com.br desenvolvedor PJ remoto" },
  { label: "Gupy", query: "site:gupy.io desenvolvedor PJ remoto -sênior -senior" },
  { label: "Inhire", query: "site:inhire.app desenvolvedor PJ remoto -sênior -senior" },
  {
    label: "Por setor",
    query:
      '"desenvolvedor" "PJ" "remoto" (indústria OR agência OR contabilidade OR clínica OR logística)',
  },
  {
    label: "Automação / n8n",
    query: '"vaga" "PJ" "remoto" (n8n OR automação OR integrações) python',
  },
  {
    label: "Por cidade",
    query: '"desenvolvedor" "PJ" "remoto" (Curitiba OR Joinville OR "Belo Horizonte" OR Goiânia)',
  },
]

const STAGES = [
  { key: "nao_aplicado", label: "Não aplicado" },
  { key: "aplicado", label: "Aplicado" },
  { key: "processo_seletivo", label: "Processo seletivo" },
  { key: "negado", label: "Negado" },
  { key: "aprovado", label: "Aprovado" },
]

// minúsculas e sem acentos, para o filtro achar "joao" e "João"
function normalizeText(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

function todayISO() {
  const d = new Date()
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${d.getFullYear()}-${month}-${day}`
}

function formatDate(iso: string) {
  if (!iso || iso.length < 10) return iso
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

// campo Vaga do card: no máximo 20 caracteres, com reticências
const CARD_ROLE_MAX = 20

function truncate(text: string, max = CARD_ROLE_MAX) {
  const value = text.trim()
  return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value
}

function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

function buildMonths(applications: JobApplication[]) {
  const months: { key: string; label: string; count: number }[] = []
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    months.push({
      key: monthKey(d),
      label: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
      count: 0,
    })
  }
  for (const application of applications) {
    const found = months.find((m) => m.key === application.applied_date.slice(0, 7))
    if (found) found.count += 1
  }
  return months
}

export default function LutePage() {
  const [applications, setApplications] = useState<JobApplication[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [formError, setFormError] = useState("")
  const [saving, setSaving] = useState(false)
  const [formCompany, setFormCompany] = useState("")
  const [formRole, setFormRole] = useState("")
  const [formDate, setFormDate] = useState(todayISO())
  const [formStage, setFormStage] = useState("aplicado")
  const [deleteConfirm, setDeleteConfirm] = useState<JobApplication | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverStage, setDragOverStage] = useState<string | null>(null)
  const [searchLabels, setSearchLabels] = useState<string[]>(SEARCH_LABELS)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState("")
  const [searchResult, setSearchResult] = useState<JobSearchResponse | null>(null)
  const [addingJob, setAddingJob] = useState<number | null>(null)
  const [addedJobs, setAddedJobs] = useState<number[]>([])
  const [openCardId, setOpenCardId] = useState<string | null>(null)
  const [cardFilter, setCardFilter] = useState("")
  const [cardForm, setCardForm] = useState({
    company: "",
    role: "",
    applied_date: "",
    stage: "aplicado",
    notes: "",
  })
  const [cardError, setCardError] = useState("")
  const [cardSaving, setCardSaving] = useState(false)
  const [undo, setUndo] = useState<JobApplication | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const hasLoadedRef = useRef(false)
  const deleteTimerRef = useRef<number | null>(null)
  const pendingDeleteRef = useRef<string | null>(null)
  const deepLinkRef = useRef(false)
  // O card é arrastável: o clique logo depois de um arrasto não deve abrir o modal.
  const suppressClickRef = useRef(false)

  // Card aberto no modal (derivado da lista, então acompanha refetch e exclusão).
  const openCard = openCardId ? applications.find((item) => item.id === openCardId) ?? null : null
  const notesValue = cardForm.notes.trim()
  const notesUrl = /^https?:\/\//i.test(notesValue) ? notesValue : ""

  const fetchApplications = useCallback(async () => {
    try {
      const data = await applicationsApi.list()
      setApplications(data)
      hasLoadedRef.current = true
      setLoadError(false)
    } catch {
      if (!hasLoadedRef.current) setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchApplications()
  }, [fetchApplications])

  // se sair da página antes do prazo do "Desfazer", conclui a exclusão na hora
  useEffect(() => {
    const flushPendingDelete = () => {
      if (deleteTimerRef.current) {
        window.clearTimeout(deleteTimerRef.current)
        deleteTimerRef.current = null
      }
      const id = pendingDeleteRef.current
      if (!id) return
      pendingDeleteRef.current = null
      // keepalive envia a exclusão mesmo ao fechar ou trocar de página
      fetch(`${API_URL}/applications/${id}`, { method: "DELETE", keepalive: true }).catch(() => {})
    }
    const handlePageHide = () => flushPendingDelete()
    window.addEventListener("pagehide", handlePageHide)
    return () => {
      window.removeEventListener("pagehide", handlePageHide)
      flushPendingDelete()
    }
  }, [])

  // abre a candidatura vinda da busca global (?card=<id>), uma vez só
  useEffect(() => {
    if (deepLinkRef.current || applications.length === 0) return
    const cardId = new URLSearchParams(window.location.search).get("card")
    if (!cardId) return
    deepLinkRef.current = true
    const found = applications.find((item) => item.id === cardId)
    if (found) handleOpenCard(found)
    window.history.replaceState({}, "", window.location.pathname)
  }, [applications])

  // Esc fecha o modal da candidatura.
  useEffect(() => {
    if (!openCardId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenCardId(null)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [openCardId])

  const handleCreate = async () => {
    if (!formCompany.trim() || !formDate) {
      setFormError("Informe a empresa e a data da candidatura.")
      return
    }
    setSaving(true)
    setFormError("")
    try {
      await applicationsApi.create({
        company: formCompany.trim(),
        role: formRole.trim(),
        applied_date: formDate,
        stage: formStage,
      })
      setFormCompany("")
      setFormRole("")
      setFormDate(todayISO())
      setFormStage("aplicado")
      await fetchApplications()
    } catch {
      setFormError("Não foi possível salvar a candidatura.")
    } finally {
      setSaving(false)
    }
  }

  const handleStageChange = async (application: JobApplication, stage: string) => {
    if (application.stage === stage) return
    setApplications((prev) =>
      prev.map((item) => (item.id === application.id ? { ...item, stage } : item))
    )
    try {
      await applicationsApi.update(application.id, { stage })
    } catch {
      await fetchApplications()
    }
  }

  const handleDrop = async (stage: string) => {
    setDragOverStage(null)
    if (!draggingId) return
    const application = applications.find((item) => item.id === draggingId)
    setDraggingId(null)
    if (application) await handleStageChange(application, stage)
  }

  // exclui da lista na hora e só chama a API depois do prazo do "Desfazer"
  const handleDelete = () => {
    if (!deleteConfirm) return
    const application = deleteConfirm
    setDeleteConfirm(null)
    setApplications((prev) => prev.filter((item) => item.id !== application.id))
    setUndo(application)
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current)
    pendingDeleteRef.current = application.id
    deleteTimerRef.current = window.setTimeout(async () => {
      deleteTimerRef.current = null
      pendingDeleteRef.current = null
      try {
        await applicationsApi.delete(application.id)
      } catch {
        setToast("Não foi possível excluir a candidatura.")
      }
      setUndo(null)
      fetchApplications()
    }, UNDO_MS)
  }

  const handleUndoDelete = () => {
    if (deleteTimerRef.current) {
      window.clearTimeout(deleteTimerRef.current)
      deleteTimerRef.current = null
    }
    pendingDeleteRef.current = null
    setUndo(null)
    fetchApplications()
  }

  const handleOpenCard = (application: JobApplication) => {
    setCardForm({
      company: application.company,
      role: application.role,
      applied_date: application.applied_date,
      stage: application.stage,
      notes: application.notes || "",
    })
    setCardError("")
    setOpenCardId(application.id)
  }

  const handleCloseCard = () => {
    setOpenCardId(null)
    setCardError("")
  }

  const handleCardSave = async () => {
    if (!openCard) return
    if (!cardForm.company.trim() || !cardForm.applied_date) {
      setCardError("Informe a empresa e a data da candidatura.")
      return
    }
    setCardSaving(true)
    setCardError("")
    try {
      const updated = await applicationsApi.update(openCard.id, {
        company: cardForm.company.trim(),
        role: cardForm.role.trim(),
        applied_date: cardForm.applied_date,
        stage: cardForm.stage,
        // null (e não undefined) para que apagar as observações seja persistido
        notes: notesValue || null,
      })
      setApplications((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      setOpenCardId(null)
    } catch {
      setCardError("Não foi possível salvar a candidatura.")
    } finally {
      setCardSaving(false)
    }
  }

  const handleCardDelete = () => {
    if (!openCard) return
    setDeleteConfirm(openCard)
    setOpenCardId(null)
  }

  const toggleSearchLabel = (label: string) => {
    setSearchLabels((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    )
  }

  const handleSearch = async () => {
    if (searchLabels.length === 0) {
      setSearchError("Escolha pelo menos uma etiqueta para buscar.")
      return
    }
    setSearching(true)
    setSearchError("")
    try {
      const data = await jobSearchApi.search(searchLabels)
      setSearchResult(data)
      setAddedJobs([])
    } catch (error) {
      setSearchResult(null)
      setSearchError(error instanceof Error ? error.message : "Não foi possível buscar as vagas.")
    } finally {
      setSearching(false)
    }
  }

  const handleAddJob = async (job: JobSearchResult) => {
    setAddingJob(job.number)
    setSearchError("")
    try {
      await applicationsApi.create({
        company: job.company || "Vaga do GitHub",
        role: job.role || job.title,
        applied_date: todayISO(),
        stage: "nao_aplicado",
        notes: job.url,
      })
      setAddedJobs((prev) => [...prev, job.number])
      await fetchApplications()
    } catch {
      setSearchError("Não foi possível adicionar essa vaga ao Lute.")
    } finally {
      setAddingJob(null)
    }
  }

  const handleRetry = () => {
    setLoadError(false)
    setLoading(true)
    fetchApplications()
  }

  if (loading || loadError) {
    return (
      <div className="lute-page">
        {loading ? <ListSkeleton rows={6} columns={5} /> : <AppLoadError onRetry={handleRetry} />}
      </div>
    )
  }

  const now = monthKey()
  const months = buildMonths(applications)
  const maxCount = Math.max(1, ...months.map((m) => m.count))
  const thisMonth = applications.filter((a) => a.applied_date.slice(0, 7) === now).length
  const inProgress = applications.filter(
    (a) => a.stage === "aplicado" || a.stage === "processo_seletivo"
  ).length
  const approved = applications.filter((a) => a.stage === "aprovado").length
  const filterQuery = cardFilter.trim()
  const normalizedFilter = normalizeText(filterQuery)
  const matchesFilter = (application: JobApplication) =>
    !normalizedFilter ||
    [application.company, application.role, application.notes || ""].some((value) =>
      normalizeText(value).includes(normalizedFilter)
    )

  return (
    <div className="lute-page">
      <header className="lute-header">
        <div className="lute-header-left">
          <Briefcase size={24} />
          <h1>Lute</h1>
          <span className="lute-header-sub">acompanhamento de vagas</span>
        </div>
      </header>

      <section className="lute-overview">
        <div className="lute-stats">
          <div className="lute-stat">
            <span className="lute-stat-value">{applications.length}</span>
            <span className="lute-stat-label">Candidaturas</span>
          </div>
          <div className="lute-stat">
            <span className="lute-stat-value">{thisMonth}</span>
            <span className="lute-stat-label">Neste mês</span>
          </div>
          <div className="lute-stat">
            <span className="lute-stat-value">{inProgress}</span>
            <span className="lute-stat-label">Em andamento</span>
          </div>
          <div className="lute-stat">
            <span className="lute-stat-value">{approved}</span>
            <span className="lute-stat-label">Aprovadas</span>
          </div>
        </div>

        <div className="lute-chart-card">
          <div className="lute-chart-title">
            <TrendingUp size={16} />
            Candidaturas por mês (últimos 12 meses)
          </div>
          <svg
            className="lute-chart"
            viewBox={`0 0 ${months.length * 10} 100`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Candidaturas por mês"
          >
            {months.map((m, index) => {
              const height = m.count > 0 ? Math.max((m.count / maxCount) * 100, 4) : 0
              return (
                <rect
                  key={m.key}
                  className="lute-chart-bar"
                  x={index * 10 + 1}
                  y={100 - height}
                  width={8}
                  height={height}
                  rx={1.5}
                />
              )
            })}
          </svg>
          <div className="lute-chart-labels">
            {months.map((m) => (
              <span key={m.key} className="lute-chart-label">
                <strong>{m.count}</strong>
                {m.label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="lute-form">
        <div className="lute-field grow">
          <label htmlFor="lute-company">Empresa</label>
          <input
            id="lute-company"
            value={formCompany}
            onChange={(e) => setFormCompany(e.target.value)}
            placeholder="Nome da empresa"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate()
            }}
          />
        </div>
        <div className="lute-field grow">
          <label htmlFor="lute-role">Vaga</label>
          <input
            id="lute-role"
            value={formRole}
            onChange={(e) => setFormRole(e.target.value)}
            placeholder="Cargo ou vaga"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate()
            }}
          />
        </div>
        <div className="lute-field">
          <label htmlFor="lute-date">Data</label>
          <input
            id="lute-date"
            type="date"
            value={formDate}
            onChange={(e) => setFormDate(e.target.value)}
          />
        </div>
        <div className="lute-field">
          <label htmlFor="lute-stage">Etapa</label>
          <select id="lute-stage" value={formStage} onChange={(e) => setFormStage(e.target.value)}>
            {STAGES.map((stage) => (
              <option key={stage.key} value={stage.key}>
                {stage.label}
              </option>
            ))}
          </select>
        </div>
        <button className="btn-primary lute-form-submit" onClick={handleCreate} disabled={saving}>
          <Plus size={16} />
          Adicionar
        </button>
        {formError && <p className="lute-form-error">{formError}</p>}
      </section>

      <section className="lute-search">
        <div className="lute-search-head">
          <div className="lute-search-title">
            <Sparkles size={16} />
            Buscar vagas
            <span className="lute-search-sub">backend-br/vagas · curadoria por IA gratuita</span>
          </div>
          <div className="lute-search-controls">
            {SEARCH_LABELS.map((label) => {
              const active = searchLabels.includes(label)
              return (
                <button
                  key={label}
                  type="button"
                  className={`lute-chip${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => toggleSearchLabel(label)}
                >
                  {label}
                </button>
              )
            })}
            <button className="btn-primary lute-search-btn" onClick={handleSearch} disabled={searching}>
              {searching ? <Loader2 size={15} className="lute-spin" /> : <Search size={15} />}
              {searching ? "Buscando..." : "Buscar"}
            </button>
          </div>
        </div>

        <div className="lute-queries">
          <span className="lute-queries-title">Atalhos no Google</span>
          <div className="lute-queries-list">
            {GOOGLE_QUERIES.map((item) => (
              <a
                key={item.label}
                className="lute-query"
                href={`https://www.google.com/search?q=${encodeURIComponent(item.query)}`}
                target="_blank"
                rel="noreferrer"
                title={item.query}
              >
                <Search size={12} />
                <span className="lute-query-label">{item.label}</span>
                <span className="lute-query-text">{item.query}</span>
                <ExternalLink size={11} />
              </a>
            ))}
          </div>
        </div>

        {searchError && <p className="lute-form-error">{searchError}</p>}

        {searchResult && (
          <>
            {searchResult.resumo && <p className="lute-search-summary">{searchResult.resumo}</p>}
            {searchResult.aviso && <p className="lute-search-note">{searchResult.aviso}</p>}
            <div className="lute-search-list">
              {searchResult.vagas.map((job) => {
                const added = addedJobs.includes(job.number)
                return (
                  <article key={job.number} className="lute-search-item">
                    <div className="lute-search-item-main">
                      <a
                        className="lute-search-item-title"
                        href={job.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {job.role || job.title}
                        <ExternalLink size={12} />
                      </a>
                      <span className="lute-search-item-company">
                        {job.company || "Empresa não informada"} · {formatDate(job.created_at)}
                      </span>
                      {job.summary && <p className="lute-search-item-text">{job.summary}</p>}
                      {job.reason && <p className="lute-search-item-reason">{job.reason}</p>}
                      <div className="lute-search-tags">
                        {job.labels.slice(0, 8).map((label) => (
                          <span key={label} className="lute-search-tag">
                            {label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      className="lute-search-add"
                      onClick={() => handleAddJob(job)}
                      disabled={added || addingJob === job.number}
                    >
                      {added ? "Adicionada" : addingJob === job.number ? "..." : "Adicionar"}
                    </button>
                  </article>
                )
              })}
            </div>
          </>
        )}
      </section>

      <div className="lute-filter">
        <Search size={15} />
        <input
          value={cardFilter}
          onChange={(e) => setCardFilter(e.target.value)}
          placeholder="Filtrar cards por empresa, vaga ou observação..."
          aria-label="Filtrar cards"
        />
        {cardFilter && (
          <button className="btn-icon" title="Limpar filtro" onClick={() => setCardFilter("")}>
            <X size={14} />
          </button>
        )}
      </div>

      <div className="lute-board">
        {STAGES.map((stage) => {
          const stageCards = applications.filter((a) => a.stage === stage.key && matchesFilter(a))
          return (
            <div
              key={stage.key}
              className={`lute-col${dragOverStage === stage.key ? " drag-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOverStage(stage.key)
              }}
              onDragLeave={() => setDragOverStage((current) => (current === stage.key ? null : current))}
              onDrop={(e) => {
                e.preventDefault()
                handleDrop(stage.key)
              }}
            >
              <div className="lute-col-header">
                <span>{stage.label}</span>
                <span className="lute-col-count">{stageCards.length}</span>
              </div>
              <div className="lute-col-body">
                {stageCards.length === 0 ? (
                  <p className="lute-col-empty">
                    {filterQuery ? "Nenhum card encontrado" : "Arraste um card para cá"}
                  </p>
                ) : (
                  stageCards.map((application) => (
                  <article
                    key={application.id}
                    className={`lute-card stage-${application.stage}${
                      draggingId === application.id ? " dragging" : ""
                    }`}
                    title="Abrir candidatura"
                    draggable
                    onClick={() => {
                      // clique depois do arrasto: só abre se não houver arrasto anterior pendente
                      if (suppressClickRef.current) {
                        suppressClickRef.current = false
                        return
                      }
                      handleOpenCard(application)
                    }}
                    onMouseDown={() => {
                      suppressClickRef.current = false
                    }}
                    onDragStart={(e) => {
                      suppressClickRef.current = true
                      setDraggingId(application.id)
                      e.dataTransfer.effectAllowed = "move"
                      e.dataTransfer.setData("text/plain", application.id)
                    }}
                    onDragEnd={() => {
                      setDraggingId(null)
                      setDragOverStage(null)
                    }}
                  >
                    <span className="lute-card-company">{application.company}</span>
                    {application.role && (
                      <span className="lute-card-role" title={application.role}>
                        {truncate(application.role)}
                      </span>
                    )}
                    <div className="lute-card-footer">
                      <span className="lute-card-date">{formatDate(application.applied_date)}</span>
                      <button
                        className="lute-card-delete"
                        title="Excluir candidatura"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeleteConfirm(application)
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    </article>
                  ))
                )}
              </div>
            </div>
          )
        })}
      </div>

      {openCard && (
        <div className="modal-overlay">
          <div
            className="modal lute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lute-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="lute-modal-title">{openCard.company}</h2>
              <button className="btn-icon" title="Fechar" onClick={handleCloseCard}>
                <span>&times;</span>
              </button>
            </div>
            <div className="modal-body">
              <div className="lute-modal-fields">
                <div className="lute-field">
                  <label htmlFor="lute-modal-company">Empresa</label>
                  <input
                    id="lute-modal-company"
                    value={cardForm.company}
                    onChange={(e) => setCardForm((prev) => ({ ...prev, company: e.target.value }))}
                    placeholder="Nome da empresa"
                    autoFocus
                  />
                </div>
                <div className="lute-field">
                  <label htmlFor="lute-modal-role">Vaga</label>
                  <input
                    id="lute-modal-role"
                    value={cardForm.role}
                    onChange={(e) => setCardForm((prev) => ({ ...prev, role: e.target.value }))}
                    placeholder="Cargo ou vaga"
                  />
                </div>
                <div className="lute-field">
                  <label htmlFor="lute-modal-date">Data</label>
                  <input
                    id="lute-modal-date"
                    type="date"
                    value={cardForm.applied_date}
                    onChange={(e) =>
                      setCardForm((prev) => ({ ...prev, applied_date: e.target.value }))
                    }
                  />
                </div>
                <div className="lute-field">
                  <label htmlFor="lute-modal-stage">Etapa</label>
                  <select
                    id="lute-modal-stage"
                    value={cardForm.stage}
                    onChange={(e) => setCardForm((prev) => ({ ...prev, stage: e.target.value }))}
                  >
                    {STAGES.map((stage) => (
                      <option key={stage.key} value={stage.key}>
                        {stage.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="lute-field">
                <label htmlFor="lute-modal-notes">Observações</label>
                <textarea
                  id="lute-modal-notes"
                  rows={4}
                  value={cardForm.notes}
                  onChange={(e) => setCardForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Anotações da candidatura"
                />
              </div>
              {notesUrl && (
                <a className="lute-modal-link" href={notesUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} />
                  Abrir link da vaga
                </a>
              )}
              {openCard.history && openCard.history.length > 0 && (
                <div className="lute-history">
                  <span className="lute-history-title">Histórico de etapas</span>
                  <ul className="lute-history-list">
                    {openCard.history.map((change) => {
                      const label = STAGES.find((s) => s.key === change.stage)?.label || change.stage
                      const when = new Date(change.created_at)
                      return (
                        <li key={change.id} className="lute-history-item">
                          <span className={`lute-history-dot stage-${change.stage}`} />
                          <span className="lute-history-stage">{label}</span>
                          <span className="lute-history-date">
                            {when.toLocaleDateString("pt-BR")}{" "}
                            {when.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              {cardError && <p className="lute-form-error">{cardError}</p>}
            </div>
            <div className="modal-footer lute-modal-footer">
              <button
                className="btn-secondary btn-danger-text lute-modal-delete"
                onClick={handleCardDelete}
              >
                <Trash2 size={14} />
                Excluir
              </button>
              <button className="btn-secondary" onClick={handleCloseCard}>
                Cancelar
              </button>
              <button
                className="btn-primary"
                onClick={handleCardSave}
                disabled={cardSaving}
              >
                {cardSaving ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteConfirm && (
        <ConfirmModal
          title="Excluir candidatura"
          message={`Tem certeza que deseja excluir a candidatura de "${deleteConfirm.company}"?`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}
      {undo && (
        <Toast
          message={`Candidatura de "${undo.company}" excluída`}
          type="success"
          actionLabel="Desfazer"
          onAction={handleUndoDelete}
          duration={UNDO_MS}
          onClose={() => setUndo(null)}
        />
      )}
      {toast && <Toast message={toast} type="error" onClose={() => setToast(null)} />}
    </div>
  )
}
