"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { DragDropContext, Droppable, DropResult } from "@hello-pangea/dnd"
import { MoreHorizontal, Search, Filter, Archive, RotateCcw, Trash2, X } from "lucide-react"
import { columnsApi, cardsApi, checklistsApi, labelsApi, settingsApi, API_URL, Column as ColumnType, Card as CardType } from "@/lib/api"
import Column from "./Column"
import CardModal from "./CardModal"
import CreateColumn from "./CreateColumn"
import ConfirmModal from "./ConfirmModal"
import Toast from "./Toast"
import { AppLoadError, BoardSkeleton } from "./AppStatus"
import { planCardDrop } from "@/lib/kanbanOrder"

const FILTERS_KEY = "kanban-filters"
const FILTERS_STORAGE = "dharma-kanban-filters"
const UNDO_MS = 6000

type Filters = { query: string; label: string; onlyDue: boolean }

const EMPTY_FILTERS: Filters = { query: "", label: "", onlyDue: false }

function loadLocalFilters(): Filters {
  try {
    const raw = window.localStorage.getItem(FILTERS_STORAGE)
    if (!raw) return EMPTY_FILTERS
    const data = JSON.parse(raw)
    return {
      query: typeof data.query === "string" ? data.query : "",
      label: typeof data.label === "string" ? data.label : "",
      onlyDue: Boolean(data.onlyDue),
    }
  } catch {
    return EMPTY_FILTERS
  }
}

// vence hoje ou amanhã (ou já atrasado)
function isDueSoon(deadline: string | null): boolean {
  if (!deadline) return false
  const due = new Date(deadline)
  const limit = new Date()
  limit.setHours(23, 59, 59, 999)
  limit.setDate(limit.getDate() + 1)
  return due <= limit
}

function isOverdue(deadline: string | null): boolean {
  if (!deadline) return false
  const due = new Date(deadline)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return due < today
}

export default function KanbanBoard() {
  const [columns, setColumns] = useState<ColumnType[]>([])
  const [cards, setCards] = useState<CardType[]>([])
  const [selectedCard, setSelectedCard] = useState<CardType | null>(null)
  const [cardToDelete, setCardToDelete] = useState<CardType | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [wallpaper, setWallpaper] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [showFilters, setShowFilters] = useState(false)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [archivedCards, setArchivedCards] = useState<CardType[]>([])
  const [archivedLoading, setArchivedLoading] = useState(false)
  const [undo, setUndo] = useState<{ card: CardType } | null>(null)
  const hasLoadedRef = useRef(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const deleteTimerRef = useRef<number | null>(null)
  const pendingDeleteRef = useRef<string | null>(null)
  const filtersLoadedRef = useRef(false)

  const fetchData = useCallback(async () => {
    try {
      const [cols, cds] = await Promise.all([
        columnsApi.list(),
        cardsApi.list(),
      ])
      setColumns(cols)
      setCards(cds)
      hasLoadedRef.current = true
      setLoadError(false)
      return cds
    } catch {
      // só mostra a tela de erro se ainda não carregou nada
      if (!hasLoadedRef.current) setLoadError(true)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const handleRetry = () => {
    setLoadError(false)
    setLoading(true)
    fetchData()
  }

  useEffect(() => {
    fetchData()
    settingsApi.get("kanban-wallpaper").then((res) => {
      if (res.value) setWallpaper(res.value)
    }).catch(() => {})
    setFilters(loadLocalFilters())
  }, [fetchData])

  // filtros salvos: navegador primeiro, API confirma depois
  useEffect(() => {
    settingsApi
      .get(FILTERS_KEY)
      .then((res) => {
        if (!res.value || filtersLoadedRef.current) return
        const data = JSON.parse(res.value)
        setFilters({
          query: typeof data.query === "string" ? data.query : "",
          label: typeof data.label === "string" ? data.label : "",
          onlyDue: Boolean(data.onlyDue),
        })
      })
      .catch(() => {})
  }, [])

  // abre o card pedido pela busca global (?card=<id>)
  useEffect(() => {
    if (cards.length === 0) return
    const cardId = new URLSearchParams(window.location.search).get("card")
    if (!cardId) return
    const found = cards.find((card) => card.id === cardId)
    if (!found) return
    setSelectedCard(found)
    window.history.replaceState({}, "", window.location.pathname)
  }, [cards])

  const updateFilters = (next: Filters) => {
    filtersLoadedRef.current = true
    setFilters(next)
    window.localStorage.setItem(FILTERS_STORAGE, JSON.stringify(next))
    settingsApi.set(FILTERS_KEY, JSON.stringify(next)).catch(() => {})
  }

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  // se a tela sair antes do prazo do "Desfazer", conclui a exclusão na hora
  const flushPendingDelete = useCallback(() => {
    if (deleteTimerRef.current) {
      window.clearTimeout(deleteTimerRef.current)
      deleteTimerRef.current = null
    }
    const id = pendingDeleteRef.current
    if (!id) return
    pendingDeleteRef.current = null
    // keepalive envia a exclusão mesmo ao fechar ou trocar de página
    fetch(`${API_URL}/cards/${id}`, { method: "DELETE", keepalive: true }).catch(() => {})
  }, [])

  useEffect(() => {
    const handlePageHide = () => flushPendingDelete()
    window.addEventListener("pagehide", handlePageHide)
    return () => {
      window.removeEventListener("pagehide", handlePageHide)
      flushPendingDelete()
    }
  }, [flushPendingDelete])

  const handleWallpaperUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (ev) => {
      const result = ev.target?.result as string
      setWallpaper(result)
      await settingsApi.set("kanban-wallpaper", result)
    }
    reader.readAsDataURL(file)
    setMenuOpen(false)
  }

  const handleRemoveWallpaper = async () => {
    setWallpaper(null)
    await settingsApi.set("kanban-wallpaper", "")
    setMenuOpen(false)
  }

  const searchTerm = filters.query.trim().toLowerCase()
  const matchesFilters = (card: CardType) => {
    if (searchTerm) {
      const haystack = `${card.title} ${card.description || ""}`.toLowerCase()
      if (!haystack.includes(searchTerm)) return false
    }
    if (filters.label) {
      if (!card.labels.some((label) => label.name === filters.label)) return false
    }
    if (filters.onlyDue && !isDueSoon(card.deadline)) return false
    return true
  }

  const visibleCards = cards.filter(matchesFilters)
  const activeFilters = Boolean(filters.query || filters.label || filters.onlyDue)
  const labelOptions = Array.from(
    new Set(cards.flatMap((card) => card.labels.map((label) => label.name)))
  ).sort()

  const getCardsForColumn = (columnId: string) =>
    visibleCards.filter((c) => c.column_id === columnId).sort((a, b) => a.position - b.position)

  const dueCards = cards.filter((card) => isDueSoon(card.deadline))

  const handleCardClick = (card: CardType) => {
    const fullCard = cards.find((c) => c.id === card.id) || card
    setSelectedCard(fullCard)
  }

  const handleCardDuplicate = async (card: CardType) => {
    const newCard = await cardsApi.create({
      column_id: card.column_id,
      title: `${card.title} (cópia)`,
      description: card.description || undefined,
      deadline: card.deadline || undefined,
    })

    for (const cl of card.checklists) {
      const newChecklist = await checklistsApi.create(newCard.id, { name: cl.name })
      for (const item of cl.items) {
        await checklistsApi.createItem(newChecklist.id, { text: item.text })
        if (item.is_checked) {
          const createdItems = await checklistsApi.list(newCard.id)
          const created = createdItems
            .find(c => c.id === newChecklist.id)
            ?.items.find(i => i.text === item.text)
          if (created) {
            await checklistsApi.updateItem(created.id, { is_checked: true })
          }
        }
      }
    }

    for (const label of card.labels) {
      await labelsApi.create(newCard.id, { name: label.name, color: label.color })
    }

    await fetchData()
  }

  const handleCardArchive = async (card: CardType) => {
    await cardsApi.update(card.id, { archived: true })
    await fetchData()
  }

  const handleCardDeleteFromContext = (card: CardType) => {
    setCardToDelete(card)
  }

  // exclui de imediato da tela e só chama a API depois de UNDO_MS.
  // O toast mostra "Desfazer" enquanto o prazo corre.
  const handleConfirmDeleteCard = () => {
    if (!cardToDelete) return
    const card = cardToDelete
    setCardToDelete(null)
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current)
    pendingDeleteRef.current = card.id
    setCards((prev) => prev.filter((c) => c.id !== card.id))
    setUndo({ card })
    deleteTimerRef.current = window.setTimeout(async () => {
      deleteTimerRef.current = null
      pendingDeleteRef.current = null
      await cardsApi.delete(card.id)
      setUndo(null)
      fetchData()
    }, UNDO_MS)
  }

  const handleUndoDelete = () => {
    if (deleteTimerRef.current) {
      window.clearTimeout(deleteTimerRef.current)
      deleteTimerRef.current = null
    }
    pendingDeleteRef.current = null
    setUndo(null)
    fetchData()
  }

  const openArchived = async () => {
    setMenuOpen(false)
    setArchivedOpen(true)
    setArchivedLoading(true)
    try {
      setArchivedCards(await cardsApi.list(undefined, true))
    } catch {
      setArchivedCards([])
    } finally {
      setArchivedLoading(false)
    }
  }

  const restoreArchived = async (card: CardType) => {
    await cardsApi.update(card.id, { archived: false })
    setArchivedCards((prev) => prev.filter((c) => c.id !== card.id))
    fetchData()
  }

  const deleteArchived = async (card: CardType) => {
    await cardsApi.delete(card.id)
    setArchivedCards((prev) => prev.filter((c) => c.id !== card.id))
  }

  const handleCardUpdated = async () => {
    const cardsAtualizados = await fetchData()
    if (!cardsAtualizados) return
    // Atualiza o card aberto apenas se o modal continuar aberto —
    // assim um save concluído depois do fechamento não reabre o modal
    // (e o card sempre mostra os dados mais recentes do servidor).
    setSelectedCard((prev) => {
      if (!prev) return prev
      return cardsAtualizados.find((c) => c.id === prev.id) ?? prev
    })
  }

  const handleDragEnd = async (result: DropResult) => {
    const { source, destination, type } = result
    if (!destination) return
    if (source.droppableId === destination.droppableId && source.index === destination.index) return

    if (type === "COLUMN") {
      const reordered = Array.from(columns)
      const [moved] = reordered.splice(source.index, 1)
      reordered.splice(destination.index, 0, moved)
      setColumns(reordered)
      await columnsApi.reorder(reordered.map((c) => c.id))
      return
    }

    const sourceColumnId = source.droppableId
    const destColumnId = destination.droppableId

    // A lista visível pode estar filtrada. O helper usa as posições da lista
    // completa para não gravar índices errados.
    const plan = planCardDrop(
      cards,
      (columnId) => getCardsForColumn(columnId).map((c) => c.id),
      { columnId: sourceColumnId, index: source.index },
      { columnId: destColumnId, index: destination.index }
    )
    if (!plan) return

    setCards((prev) =>
      prev.map((c) => {
        const position = plan.positions[c.id]
        if (position === undefined) return c
        return {
          ...c,
          position,
          column_id: plan.columnIds[c.id] ?? c.column_id,
        }
      })
    )

    await cardsApi.move(plan.movedId, { column_id: plan.columnId, position: plan.position })

    for (const [id, position] of Object.entries(plan.positions)) {
      if (id === plan.movedId) continue
      const original = cards.find((c) => c.id === id)
      if (original && original.position !== position) {
        await cardsApi.update(id, { position })
      }
    }
  }

  if (loading) {
    return (
      <div className="kanban">
        <BoardSkeleton />
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="kanban">
        <AppLoadError onRetry={handleRetry} />
      </div>
    )
  }

  return (
    <div
      className="kanban"
      style={wallpaper ? { backgroundImage: `url(${wallpaper})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      <header className="kanban-header">
        <h1>Kanban</h1>
        <div className="kanban-header-actions">
          <button
            className={`btn-icon${showFilters ? " active" : ""}`}
            title="Filtrar cards"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((open) => !open)}
          >
            <Filter size={18} />
          </button>
          <div className="kanban-header-menu" ref={menuRef}>
            <button className="btn-icon" onClick={() => setMenuOpen(!menuOpen)} title="Mais opções">
              <MoreHorizontal size={20} />
            </button>
            {menuOpen && (
              <div className="dropdown-menu">
                <button onClick={() => fileInputRef.current?.click()}>
                  Trocar wallpaper
                </button>
                {wallpaper && (
                  <button onClick={handleRemoveWallpaper} className="btn-danger-text">
                    Remover wallpaper
                  </button>
                )}
                <button onClick={openArchived}>
                  <Archive size={14} />
                  Cards arquivados
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleWallpaperUpload}
            />
          </div>
        </div>
      </header>

      {dueCards.length > 0 && (
        <div className="kanban-due-bar">
          <span className="kanban-due-label">Prazos próximos</span>
          <div className="kanban-due-list">
            {dueCards.slice(0, 6).map((card) => (
              <button
                key={card.id}
                className={`kanban-due-chip${isOverdue(card.deadline) ? " overdue" : ""}`}
                onClick={() => handleCardClick(card)}
                title={`Abrir ${card.title}`}
              >
                {card.title}
              </button>
            ))}
            {dueCards.length > 6 && (
              <span className="kanban-due-more">+{dueCards.length - 6}</span>
            )}
          </div>
        </div>
      )}

      {showFilters && (
        <div className="kanban-filters">
          <div className="kanban-filter-search">
            <Search size={15} />
            <input
              value={filters.query}
              onChange={(e) => updateFilters({ ...filters, query: e.target.value })}
              placeholder="Buscar por título ou descrição..."
              aria-label="Buscar cards"
            />
          </div>
          <select
            value={filters.label}
            onChange={(e) => updateFilters({ ...filters, label: e.target.value })}
            aria-label="Filtrar por etiqueta"
          >
            <option value="">Todas as etiquetas</option>
            {labelOptions.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
          <label className="kanban-filter-check">
            <input
              type="checkbox"
              checked={filters.onlyDue}
              onChange={(e) => updateFilters({ ...filters, onlyDue: e.target.checked })}
            />
            Só prazos até amanhã
          </label>
          {activeFilters && (
            <button className="btn-secondary btn-sm" onClick={() => updateFilters(EMPTY_FILTERS)}>
              <X size={13} />
              Limpar filtros
            </button>
          )}
          <span className="kanban-filter-count">
            {visibleCards.length} de {cards.length} cards
          </span>
        </div>
      )}

      <DragDropContext onDragEnd={handleDragEnd}>
        <Droppable droppableId="columns" direction="horizontal" type="COLUMN">
          {(provided) => (
            <div className="kanban-board" ref={provided.innerRef} {...provided.droppableProps}>
              {columns.map((col, index) => (
                <Column
                  key={col.id}
                  column={col}
                  cards={getCardsForColumn(col.id)}
                  onRefresh={fetchData}
                  onCardClick={handleCardClick}
                  onCardDuplicate={handleCardDuplicate}
                  onCardDelete={handleCardDeleteFromContext}
                  onCardArchive={handleCardArchive}
                  index={index}
                />
              ))}
              {provided.placeholder}
              <CreateColumn onCreated={fetchData} />
            </div>
          )}
        </Droppable>
      </DragDropContext>
      {selectedCard && (
        <CardModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
          onUpdated={handleCardUpdated}
          onDeleted={() => { setSelectedCard(null); fetchData() }}
        />
      )}
      {cardToDelete && (
        <ConfirmModal
          title="Deletar card"
          message="Tem certeza que deseja deletar este card?"
          onConfirm={handleConfirmDeleteCard}
          onCancel={() => setCardToDelete(null)}
        />
      )}
      {archivedOpen && (
        <div className="modal-overlay">
          <div className="modal songs-form-modal archived-modal" role="dialog" aria-modal="true" aria-label="Cards arquivados">
            <div className="modal-header">
              <h2>Cards arquivados</h2>
              <button className="btn-icon" onClick={() => setArchivedOpen(false)} aria-label="Fechar">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {archivedLoading ? (
                <p className="archived-empty">Carregando...</p>
              ) : archivedCards.length === 0 ? (
                <p className="archived-empty">Nenhum card arquivado.</p>
              ) : (
                <ul className="archived-list">
                  {archivedCards.map((card) => (
                    <li key={card.id} className="archived-item">
                      <span className="archived-title">{card.title}</span>
                      <button className="btn-secondary btn-sm" onClick={() => restoreArchived(card)}>
                        <RotateCcw size={13} />
                        Restaurar
                      </button>
                      <button className="btn-icon btn-danger" title="Excluir de vez" onClick={() => deleteArchived(card)}>
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
      {undo && (
        <Toast
          message={`Card "${undo.card.title}" excluído`}
          type="success"
          actionLabel="Desfazer"
          onAction={handleUndoDelete}
          duration={UNDO_MS}
          onClose={() => setUndo(null)}
        />
      )}
    </div>
  )
}
