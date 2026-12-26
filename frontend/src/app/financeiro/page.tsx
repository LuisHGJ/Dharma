"use client"

import { useCallback, useEffect, useState } from "react"
import { Wallet, Plus, Pencil, Trash2, TrendingUp, TrendingDown } from "lucide-react"
import { financeApi, FinanceTransaction, Investment, InvestmentSnapshot } from "@/lib/api"
import ConfirmModal from "../components/ConfirmModal"
import { AppLoader, AppLoadError } from "../components/AppStatus"

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
const formatBRL = (value: number) => brl.format(Number.isFinite(value) ? value : 0)

function todayISO() {
  const d = new Date()
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${d.getFullYear()}-${month}-${day}`
}

function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

function formatDate(iso: string) {
  if (!iso || iso.length < 10) return iso
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

function parseAmount(raw: string) {
  const value = Number(raw.replace(",", "."))
  return Number.isFinite(value) ? value : NaN
}

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
]
const FIRST_YEAR = 2027

// filtro padrão: mês atual se o ano já for 2027+, senão janeiro de 2027
function defaultFilter() {
  const now = new Date()
  const year = Math.max(FIRST_YEAR, now.getFullYear())
  return { year, month: year === now.getFullYear() ? now.getMonth() + 1 : 1 }
}

// últimos 6 meses até o mês filtrado (mais antigo primeiro), com receitas e despesas somadas
function buildMonthlyBars(transactions: FinanceTransaction[], year: number, month: number) {
  const bars = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, month - 1 - i, 1)
    const key = monthKey(d)
    const label = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")
    const monthTx = transactions.filter((t) => t.date.slice(0, 7) === key)
    bars.push({
      key,
      label,
      income: monthTx.filter((t) => t.kind === "income").reduce((sum, t) => sum + t.amount, 0),
      expense: monthTx.filter((t) => t.kind === "expense").reduce((sum, t) => sum + t.amount, 0),
    })
  }
  return bars
}

export default function FinanceiroPage() {
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([])
  const [investments, setInvestments] = useState<Investment[]>([])
  const [history, setHistory] = useState<InvestmentSnapshot[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState("")

  const [txKind, setTxKind] = useState<"income" | "expense">("expense")
  const [txDescription, setTxDescription] = useState("")
  const [txCategory, setTxCategory] = useState("")
  const [txAmount, setTxAmount] = useState("")
  const [txDate, setTxDate] = useState(todayISO())
  const [editingTxId, setEditingTxId] = useState<string | null>(null)

  const [invBank, setInvBank] = useState("")
  const [invAmount, setInvAmount] = useState("")
  const [invDate, setInvDate] = useState(todayISO())
  const [editingInvId, setEditingInvId] = useState<string | null>(null)

  const [filter, setFilter] = useState(defaultFilter)
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: "transaction" | "investment"; id: string; label: string } | null
  >(null)

  const fetchAll = useCallback(async () => {
    try {
      const [tx, inv, hist] = await Promise.all([
        financeApi.listTransactions(),
        financeApi.listInvestments(),
        financeApi.investmentHistory(),
      ])
      setTransactions(tx)
      setInvestments(inv)
      setHistory(hist)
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

  // ---------- Transações ----------
  const resetTxForm = () => {
    setTxKind("expense")
    setTxDescription("")
    setTxCategory("")
    setTxAmount("")
    setTxDate(todayISO())
    setEditingTxId(null)
  }

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = parseAmount(txAmount)
    if (!txDescription.trim() || !txDate || !Number.isFinite(amount) || amount <= 0) {
      setError("Informe descrição, valor maior que zero e data.")
      return
    }
    setError("")
    try {
      const payload = {
        kind: txKind,
        description: txDescription.trim(),
        category: txCategory.trim(),
        amount,
        date: txDate,
      }
      if (editingTxId) await financeApi.updateTransaction(editingTxId, payload)
      else await financeApi.createTransaction(payload)
      resetTxForm()
      await fetchAll()
    } catch {
      setError("Não foi possível salvar o lançamento.")
    }
  }

  const handleEditTransaction = (transaction: FinanceTransaction) => {
    setEditingTxId(transaction.id)
    setTxKind(transaction.kind === "income" ? "income" : "expense")
    setTxDescription(transaction.description)
    setTxCategory(transaction.category || "")
    setTxAmount(String(transaction.amount))
    setTxDate(transaction.date)
  }

  // ---------- Investimentos ----------
  const resetInvForm = () => {
    setInvBank("")
    setInvAmount("")
    setInvDate(todayISO())
    setEditingInvId(null)
  }

  const handleSaveInvestment = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = parseAmount(invAmount)
    if (!invDate || !Number.isFinite(amount) || amount < 0) {
      setError("Informe a data e um valor válido para o investimento.")
      return
    }
    setError("")
    try {
      const payload = {
        bank: invBank.trim(),
        amount,
        date: invDate,
      }
      if (editingInvId) await financeApi.updateInvestment(editingInvId, payload)
      else await financeApi.createInvestment(payload)
      resetInvForm()
      await fetchAll()
    } catch {
      setError("Não foi possível salvar o investimento.")
    }
  }

  const handleEditInvestment = (investment: Investment) => {
    setEditingInvId(investment.id)
    setInvBank(investment.bank || "")
    setInvAmount(String(investment.amount))
    setInvDate(investment.date || todayISO())
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      if (target.kind === "transaction") await financeApi.deleteTransaction(target.id)
      else await financeApi.deleteInvestment(target.id)
      await fetchAll()
    } catch {
      setError("Não foi possível excluir.")
    }
  }

  const handleRetry = () => {
    setLoading(true)
    setLoadError(false)
    fetchAll()
  }

  if (loading) {
    return (
      <div className="finance-page">
        <AppLoader />
      </div>
    )
  }
  if (loadError) {
    return (
      <div className="finance-page">
        <AppLoadError onRetry={handleRetry} />
      </div>
    )
  }

  const selectedKey = `${filter.year}-${String(filter.month).padStart(2, "0")}`
  const monthTx = transactions.filter((t) => t.date.slice(0, 7) === selectedKey)
  const incomeMonth = monthTx.filter((t) => t.kind === "income").reduce((s, t) => s + t.amount, 0)
  const expenseMonth = monthTx.filter((t) => t.kind === "expense").reduce((s, t) => s + t.amount, 0)
  const balanceMonth = incomeMonth - expenseMonth
  const monthInvestments = investments.filter((i) => (i.date || "").slice(0, 7) === selectedKey)
  const totalInvested = monthInvestments.reduce((s, i) => s + i.amount, 0)
  const monthHistory = history.filter((h) => (h.created_at || "").slice(0, 7) === selectedKey)
  const monthlyBars = buildMonthlyBars(transactions, filter.year, filter.month)
  const maxBar = Math.max(1, ...monthlyBars.flatMap((m) => [m.income, m.expense]))
  const years: number[] = []
  const lastYear = Math.max(FIRST_YEAR, new Date().getFullYear()) + 2
  for (let y = FIRST_YEAR; y <= lastYear; y++) years.push(y)

  // pontos do gráfico de investimentos (total ao longo do tempo, só no mês filtrado)
  const histValues = monthHistory.map((h) => h.total)
  const histMin = histValues.length ? Math.min(...histValues) : 0
  const histMax = histValues.length ? Math.max(...histValues) : 0
  const histSpan = histMax - histMin || 1
  const chartW = 300
  const chartH = 100
  const points = monthHistory.map((h, index) => {
    const x = monthHistory.length === 1 ? chartW : (index / (monthHistory.length - 1)) * chartW
    const y = chartH - ((h.total - histMin) / histSpan) * (chartH - 12) - 6
    return { x, y }
  })
  const linePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
  const areaPoints =
    points.length > 1
      ? `0,${chartH} ${linePoints} ${chartW},${chartH}`
      : ""

  return (
    <div className="finance-page">
      <header className="finance-header">
        <div className="finance-header-left">
          <Wallet size={24} />
          <h1>Financeiro</h1>
          <span className="finance-header-sub">visão rápida do mês e dos investimentos</span>
        </div>
        <div className="finance-filter">
          <label htmlFor="finance-filter-month">Mês</label>
          <select
            id="finance-filter-month"
            value={filter.month}
            onChange={(e) => setFilter((prev) => ({ ...prev, month: Number(e.target.value) }))}
          >
            {MONTHS.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
          <label htmlFor="finance-filter-year">Ano</label>
          <select
            id="finance-filter-year"
            value={filter.year}
            onChange={(e) => setFilter((prev) => ({ ...prev, year: Number(e.target.value) }))}
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
      </header>

      {error && <p className="finance-error">{error}</p>}

      <section className="finance-kpis">
        <div className="finance-kpi">
          <span className="finance-kpi-label">Saldo do mês</span>
          <span className={`finance-kpi-value ${balanceMonth < 0 ? "negative" : "positive"}`}>
            {formatBRL(balanceMonth)}
          </span>
          <span className="finance-kpi-note">receitas menos despesas</span>
        </div>
        <div className="finance-kpi">
          <span className="finance-kpi-label">Receitas do mês</span>
          <span className="finance-kpi-value positive">{formatBRL(incomeMonth)}</span>
          <span className="finance-kpi-note">{monthTx.filter((t) => t.kind === "income").length} lançamentos</span>
        </div>
        <div className="finance-kpi">
          <span className="finance-kpi-label">Despesas do mês</span>
          <span className="finance-kpi-value negative">{formatBRL(expenseMonth)}</span>
          <span className="finance-kpi-note">{monthTx.filter((t) => t.kind === "expense").length} lançamentos</span>
        </div>
        <div className="finance-kpi">
          <span className="finance-kpi-label">Investimentos</span>
          <span className="finance-kpi-value">{formatBRL(totalInvested)}</span>
          <span className="finance-kpi-note">{monthInvestments.length} no mês filtrado</span>
        </div>
      </section>

      <section className="finance-grid">
        <div className="finance-panel">
          <div className="finance-panel-head">
            <h2>Investimentos ao longo do tempo</h2>
            <span className="finance-panel-total">{formatBRL(totalInvested)}</span>
          </div>

          {monthHistory.length === 0 ? (
            <p className="finance-empty">Nenhuma movimentação de investimento neste mês.</p>
          ) : (
            <>
              <svg
                className="finance-chart"
                viewBox={`0 0 ${chartW} ${chartH}`}
                preserveAspectRatio="none"
                role="img"
                aria-label="Evolução do total investido"
              >
                {points.length > 1 && <polygon className="finance-chart-area" points={areaPoints} />}
                {points.length > 1 && (
                  <polyline className="finance-chart-line" points={linePoints} vectorEffect="non-scaling-stroke" />
                )}
                {points.length === 1 && (
                  <circle className="finance-chart-dot" cx={points[0].x} cy={points[0].y} r={3} />
                )}
              </svg>
              <div className="finance-chart-labels">
                <span>{formatDate(monthHistory[0].created_at.slice(0, 10))}</span>
                <span>{formatDate(monthHistory[monthHistory.length - 1].created_at.slice(0, 10))}</span>
              </div>
              <p className="finance-chart-hint">
                Cada criação, edição ou exclusão de investimento registra um ponto.
              </p>
            </>
          )}

          <form className="finance-form finance-form-invest" onSubmit={handleSaveInvestment}>
            <input
              aria-label="Banco do investimento"
              placeholder="Banco (ex: Nubank, XP...)"
              value={invBank}
              onChange={(e) => setInvBank(e.target.value)}
            />
            <input
              aria-label="Valor do investimento"
              type="number"
              step="0.01"
              min="0"
              placeholder="Valor (R$)"
              value={invAmount}
              onChange={(e) => setInvAmount(e.target.value)}
            />
            <input
              aria-label="Data do investimento"
              type="date"
              value={invDate}
              onChange={(e) => setInvDate(e.target.value)}
            />
            <button type="submit" className="btn-primary finance-form-btn">
              {editingInvId ? "Salvar" : <><Plus size={15} /> Adicionar</>}
            </button>
            {editingInvId && (
              <button type="button" className="btn-secondary finance-form-btn" onClick={resetInvForm}>
                Cancelar
              </button>
            )}
          </form>

          {monthInvestments.length === 0 ? (
            <p className="finance-empty">Nenhum investimento neste mês.</p>
          ) : (
            <ul className="finance-list">
              {monthInvestments.map((investment) => (
                <li key={investment.id} className="finance-item">
                  <div className="finance-item-main">
                    <span className="finance-item-title">{investment.bank || "Investimento"}</span>
                    {investment.date && (
                      <span className="finance-item-sub">{formatDate(investment.date)}</span>
                    )}
                  </div>
                  <span className="finance-item-amount">{formatBRL(investment.amount)}</span>
                  <button
                    className="btn-icon"
                    title="Editar investimento"
                    onClick={() => handleEditInvestment(investment)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="btn-icon"
                    title="Excluir investimento"
                    onClick={() =>
                      setDeleteTarget({
                        kind: "investment",
                        id: investment.id,
                        label: investment.bank || "Investimento",
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="finance-panel">
          <div className="finance-panel-head">
            <h2>Lançamentos</h2>
          </div>

          <form className="finance-form finance-form-tx" onSubmit={handleSaveTransaction}>
            <select
              aria-label="Tipo"
              value={txKind}
              onChange={(e) => setTxKind(e.target.value as "income" | "expense")}
            >
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
            <input
              aria-label="Descrição"
              placeholder="Descrição"
              value={txDescription}
              onChange={(e) => setTxDescription(e.target.value)}
            />
            <input
              aria-label="Categoria"
              placeholder="Categoria (opcional)"
              value={txCategory}
              onChange={(e) => setTxCategory(e.target.value)}
            />
            <input
              aria-label="Valor"
              type="number"
              step="0.01"
              min="0"
              placeholder="Valor (R$)"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
            />
            <input
              aria-label="Data"
              type="date"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
            />
            <button type="submit" className="btn-primary finance-form-btn">
              {editingTxId ? "Salvar" : <><Plus size={15} /> Adicionar</>}
            </button>
            {editingTxId && (
              <button type="button" className="btn-secondary finance-form-btn" onClick={resetTxForm}>
                Cancelar
              </button>
            )}
          </form>

          <div className="finance-bars">
            <span className="finance-bars-title">Últimos 6 meses</span>
            <div className="finance-bars-chart">
              {monthlyBars.map((m) => (
                <div key={m.key} className="finance-bars-month">
                  <div className="finance-bars-cols">
                    <span
                      className="finance-bar income"
                      style={{ height: `${(m.income / maxBar) * 100}%` }}
                      title={`Receitas: ${formatBRL(m.income)}`}
                    />
                    <span
                      className="finance-bar expense"
                      style={{ height: `${(m.expense / maxBar) * 100}%` }}
                      title={`Despesas: ${formatBRL(m.expense)}`}
                    />
                  </div>
                  <span className="finance-bars-label">{m.label}</span>
                </div>
              ))}
            </div>
            <div className="finance-bars-legend">
              <span><i className="dot income" /> Receitas</span>
              <span><i className="dot expense" /> Despesas</span>
            </div>
          </div>

          {monthTx.length === 0 ? (
            <p className="finance-empty">Nenhum lançamento neste mês.</p>
          ) : (
            <ul className="finance-list finance-tx-list">
              {monthTx.map((transaction) => (
                <li key={transaction.id} className="finance-item">
                  <div className="finance-item-main">
                    <span className="finance-item-title">
                      {transaction.kind === "income" ? (
                        <TrendingUp size={13} className="finance-tx-icon income" />
                      ) : (
                        <TrendingDown size={13} className="finance-tx-icon expense" />
                      )}
                      {transaction.description}
                    </span>
                    <span className="finance-item-sub">
                      {formatDate(transaction.date)}
                      {transaction.category ? ` · ${transaction.category}` : ""}
                    </span>
                  </div>
                  <span
                    className={`finance-item-amount ${transaction.kind === "income" ? "positive" : "negative"}`}
                  >
                    {transaction.kind === "income" ? "+" : "-"}
                    {formatBRL(transaction.amount)}
                  </span>
                  <button
                    className="btn-icon"
                    title="Editar lançamento"
                    onClick={() => handleEditTransaction(transaction)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="btn-icon"
                    title="Excluir lançamento"
                    onClick={() =>
                      setDeleteTarget({
                        kind: "transaction",
                        id: transaction.id,
                        label: transaction.description,
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {deleteTarget && (
        <ConfirmModal
          title={deleteTarget.kind === "investment" ? "Excluir investimento" : "Excluir lançamento"}
          message={`Tem certeza que deseja excluir "${deleteTarget.label}"?`}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

    </div>
  )
}
