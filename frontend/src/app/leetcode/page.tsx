"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Code2, Plus, Pencil, Trash2, X } from "lucide-react"
import { leetcodeApi, LeetCodeProblem, LeetCodeTopic, LeetCodeDomain } from "@/lib/api"
import ConfirmModal from "../components/ConfirmModal"
import { AppLoader, AppLoadError } from "../components/AppStatus"

const DIFFICULTIES = ["Easy", "Medium", "Hard"] as const

const DOMAINS: { value: LeetCodeDomain; label: string }[] = [
  { value: "nao_iniciado", label: "Não iniciado" },
  { value: "aprendendo", label: "Aprendendo" },
  { value: "precisa_pratica", label: "Precisa de prática" },
  { value: "bom_dominio", label: "Bom domínio" },
]

const MASTERY_CRITERIA = [
  "Identificar quando utilizar a técnica.",
  "Explicar por que ela funciona.",
  "Implementá-la sem consultar soluções.",
  "Resolver problemas diferentes que utilizem a mesma técnica.",
  "Identificar a complexidade Big O da solução.",
]

const FALLBACK_TOPICS = [
  "Two Pointers",
  "Hash Map",
  "Sliding Window",
  "Binary Search",
  "Stack",
  "Linked List",
  "Trees",
  "Graphs",
  "Dynamic Programming",
]

function todayISO() {
  const d = new Date()
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${d.getFullYear()}-${month}-${day}`
}

function formatDate(iso: string | null | undefined) {
  if (!iso || iso.length < 10) return "—"
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

// segunda-feira da semana de uma data ISO (YYYY-MM-DD)
function weekStart(iso: string) {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  const offset = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - offset)
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${d.getFullYear()}-${month}-${day}`
}

interface WeekRow {
  start: string
  solved: number
  alone: number
  review: number
}

function buildWeeks(problems: LeetCodeProblem[]): WeekRow[] {
  const map = new Map<string, WeekRow>()
  for (const p of problems) {
    if (!p.solved_date) continue
    const start = weekStart(p.solved_date)
    const row = map.get(start) || { start, solved: 0, alone: 0, review: 0 }
    row.solved += 1
    if (p.solved_alone) row.alone += 1
    if (p.review_date) row.review += 1
    map.set(start, row)
  }
  return Array.from(map.values()).sort((a, b) => (a.start < b.start ? 1 : -1))
}

export default function LeetCodePage() {
  const [problems, setProblems] = useState<LeetCodeProblem[]>([])
  const [topics, setTopics] = useState<LeetCodeTopic[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState("")

  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [topic, setTopic] = useState(FALLBACK_TOPICS[0])
  const [difficulty, setDifficulty] = useState<string>("Easy")
  const [solvedAlone, setSolvedAlone] = useState(false)
  const [solvedDate, setSolvedDate] = useState(todayISO())
  const [reviewDate, setReviewDate] = useState("")

  const [deleteTarget, setDeleteTarget] = useState<LeetCodeProblem | null>(null)

  const fetchAll = useCallback(async () => {
    try {
      const [probs, tops] = await Promise.all([leetcodeApi.listProblems(), leetcodeApi.listTopics()])
      setProblems(probs)
      setTopics(tops)
      setLoadError(false)
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  const topicNames = useMemo(
    () => (topics.length > 0 ? topics.map((t) => t.name) : FALLBACK_TOPICS),
    [topics],
  )

  const topicCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of problems) counts.set(p.topic, (counts.get(p.topic) || 0) + 1)
    return counts
  }, [problems])

  const weeks = useMemo(() => buildWeeks(problems), [problems])

  const resetForm = () => {
    setEditingId(null)
    setName("")
    setTopic(topicNames[0] || FALLBACK_TOPICS[0])
    setDifficulty("Easy")
    setSolvedAlone(false)
    setSolvedDate(todayISO())
    setReviewDate("")
    setError("")
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !solvedDate) {
      setError("Informe o nome do problema e a data.")
      return
    }
    setError("")
    try {
      const payload = {
        name: name.trim(),
        topic,
        difficulty,
        solved_alone: solvedAlone,
        solved_date: solvedDate,
        review_date: reviewDate || null,
      }
      if (editingId) await leetcodeApi.updateProblem(editingId, payload)
      else await leetcodeApi.createProblem(payload)
      resetForm()
      await fetchAll()
    } catch {
      setError("Não foi possível salvar o problema.")
    }
  }

  const handleEdit = (problem: LeetCodeProblem) => {
    setEditingId(problem.id)
    setName(problem.name)
    setTopic(problem.topic)
    setDifficulty(problem.difficulty)
    setSolvedAlone(problem.solved_alone)
    setSolvedDate(problem.solved_date)
    setReviewDate(problem.review_date || "")
    setError("")
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await leetcodeApi.deleteProblem(target.id)
      if (editingId === target.id) resetForm()
      await fetchAll()
    } catch {
      setError("Não foi possível excluir o problema.")
    }
  }

  const handleDomainChange = async (topicItem: LeetCodeTopic, level: string) => {
    setTopics((prev) => prev.map((t) => (t.id === topicItem.id ? { ...t, level: level as LeetCodeDomain } : t)))
    try {
      await leetcodeApi.updateTopic(topicItem.id, level)
    } catch {
      setError("Não foi possível salvar o domínio.")
      await fetchAll()
    }
  }

  if (loading || loadError) {
    return (
      <div className="songs-page">
        {loading ? <AppLoader /> : <AppLoadError onRetry={() => { setLoadError(false); setLoading(true); fetchAll() }} />}
      </div>
    )
  }

  return (
    <div className="leetcode-page">
      <header className="songs-header">
        <div className="songs-header-left">
          <Code2 size={24} />
          <h1>LeetCode</h1>
        </div>
      </header>

      {/* 1. Planilha de acompanhamento */}
      <section className="leetcode-section">
        <h2 className="leetcode-section-title">Planilha de acompanhamento</h2>
        <form className="leetcode-form" onSubmit={handleSave}>
          <div className="leetcode-form-field leetcode-field-name">
            <label>Problema</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Two Sum"
            />
          </div>
          <div className="leetcode-form-field">
            <label>Estrutura/algoritmo</label>
            <select value={topic} onChange={(e) => setTopic(e.target.value)}>
              {topicNames.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="leetcode-form-field">
            <label>Dificuldade</label>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div className="leetcode-form-field">
            <label>Resolvido sozinho?</label>
            <select value={solvedAlone ? "sim" : "nao"} onChange={(e) => setSolvedAlone(e.target.value === "sim")}>
              <option value="nao">Não</option>
              <option value="sim">Sim</option>
            </select>
          </div>
          <div className="leetcode-form-field">
            <label>Data</label>
            <input type="date" value={solvedDate} onChange={(e) => setSolvedDate(e.target.value)} />
          </div>
          <div className="leetcode-form-field">
            <label>Revisão</label>
            <input type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} />
          </div>
          <div className="leetcode-form-actions">
            <button type="submit" className="btn-primary">
              <Plus size={16} />
              {editingId ? "Salvar" : "Adicionar"}
            </button>
            {editingId && (
              <button type="button" className="btn-secondary" onClick={resetForm}>
                Cancelar
              </button>
            )}
          </div>
        </form>
        {error && <p className="finance-error">{error}</p>}

        <div className="songs-table-wrapper leetcode-table-wrapper">
          <table className="songs-table">
            <thead>
              <tr>
                <th>Problema</th>
                <th>Estrutura/algoritmo</th>
                <th>Dificuldade</th>
                <th>Resolvido sozinho?</th>
                <th>Data</th>
                <th>Revisão</th>
                <th className="songs-actions-col" />
              </tr>
            </thead>
            <tbody>
              {problems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="songs-empty">
                    Nenhum problema registrado ainda. Adicione o primeiro acima.
                  </td>
                </tr>
              ) : (
                problems.map((p) => (
                  <tr key={p.id}>
                    <td className="songs-name-cell">{p.name}</td>
                    <td>{p.topic}</td>
                    <td>
                      <span className={`leetcode-badge difficulty-${p.difficulty.toLowerCase()}`}>{p.difficulty}</span>
                    </td>
                    <td>{p.solved_alone ? "Sim" : "Não"}</td>
                    <td>{formatDate(p.solved_date)}</td>
                    <td>{formatDate(p.review_date)}</td>
                    <td className="songs-actions-cell">
                      <button className="btn-icon" title="Editar" onClick={() => handleEdit(p)}>
                        <Pencil size={14} />
                      </button>
                      <button className="btn-icon btn-danger" title="Excluir" onClick={() => setDeleteTarget(p)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Domínio por assunto */}
      <section className="leetcode-section">
        <h2 className="leetcode-section-title">Domínio por assunto</h2>
        <div className="songs-table-wrapper leetcode-table-wrapper">
          <table className="songs-table">
            <thead>
              <tr>
                <th>Assunto</th>
                <th>Problemas resolvidos</th>
                <th>Domínio</th>
              </tr>
            </thead>
            <tbody>
              {topics.map((t) => (
                <tr key={t.id}>
                  <td className="songs-name-cell">{t.name}</td>
                  <td>{topicCounts.get(t.name) || 0}</td>
                  <td>
                    <select
                      className={`leetcode-domain-select domain-${t.level}`}
                      value={t.level}
                      onChange={(e) => handleDomainChange(t, e.target.value)}
                    >
                      {DOMAINS.map((d) => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="leetcode-criteria">
          <h3>Considere dominado quando conseguir:</h3>
          <ul>
            {MASTERY_CRITERIA.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* 3. Evolução semanal */}
      <section className="leetcode-section">
        <h2 className="leetcode-section-title">Evolução semanal</h2>
        <div className="songs-table-wrapper leetcode-table-wrapper">
          <table className="songs-table">
            <thead>
              <tr>
                <th>Semana</th>
                <th>Problemas resolvidos</th>
                <th>Resolvidos sem ajuda</th>
                <th>Precisou revisar</th>
              </tr>
            </thead>
            <tbody>
              {weeks.length === 0 ? (
                <tr>
                  <td colSpan={4} className="songs-empty">
                    Sem registros ainda. A semana aparece quando você adiciona um problema.
                  </td>
                </tr>
              ) : (
                weeks.map((w) => (
                  <tr key={w.start}>
                    <td>Semana de {formatDate(w.start)}</td>
                    <td>{w.solved}</td>
                    <td>{w.alone}</td>
                    <td>{w.review}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="leetcode-hint">
          &quot;Precisou revisar&quot; conta os problemas da semana com data de revisão marcada.
        </p>
      </section>

      {deleteTarget && (
        <ConfirmModal
          title="Excluir problema"
          message={`Tem certeza que deseja excluir "${deleteTarget.name}"?`}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
