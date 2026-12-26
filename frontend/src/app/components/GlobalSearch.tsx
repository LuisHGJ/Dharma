"use client"

import { useCallback, useEffect, useRef, useState, type ElementType } from "react"
import { Search, X, LayoutGrid, Music, ScrollText, Briefcase, Target, CornerDownLeft } from "lucide-react"
import { cardsApi, GlobalSearchResponse } from "@/lib/api"

type Hit = { key: string; label: string; hint: string; href: string; icon: ElementType }

const EMPTY: GlobalSearchResponse = {
  query: "",
  cards: [],
  songs: [],
  scripts: [],
  applications: [],
  goals: [],
}

// Paleta de busca global: Ctrl+K abre, setas navegam, Enter abre o item.
export default function GlobalSearch() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [data, setData] = useState<GlobalSearchResponse>(EMPTY)
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const close = useCallback(() => {
    setOpen(false)
    setQuery("")
    setData(EMPTY)
    setActive(0)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setOpen((current) => !current)
      }
      if (event.key === "Escape") close()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [close])

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 30)
      return () => clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    const term = query.trim()
    if (!term) {
      setData(EMPTY)
      setLoading(false)
      return
    }
    setLoading(true)
    let cancelled = false
    const timer = setTimeout(() => {
      cardsApi
        .search(term)
        .then((res) => {
          if (cancelled) return
          setData(res)
          setActive(0)
        })
        .catch(() => {
          if (!cancelled) setData(EMPTY)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 220)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  const hits: Hit[] = [
    ...data.cards.map((card) => ({
      key: `card-${card.id}`,
      label: card.title,
      hint: card.column,
      href: `/?card=${card.id}`,
      icon: LayoutGrid,
    })),
    ...data.applications.map((app) => ({
      key: `app-${app.id}`,
      label: app.company,
      hint: app.role || "Candidatura",
      href: `/lute?card=${app.id}`,
      icon: Briefcase,
    })),
    ...data.songs.map((song) => ({
      key: `song-${song.id}`,
      label: song.name,
      hint: "Música",
      href: "/songs",
      icon: Music,
    })),
    ...data.scripts.map((script) => ({
      key: `script-${script.id}`,
      label: script.name,
      hint: `${script.steps} ${script.steps === 1 ? "passo" : "passos"}`,
      href: `/scripts?script=${script.id}`,
      icon: ScrollText,
    })),
    ...data.goals.map((goal) => ({
      key: `goal-${goal.id}`,
      label: goal.name,
      hint: goal.category,
      href: "/goals",
      icon: Target,
    })),
  ]

  const go = (hit: Hit) => {
    window.location.assign(hit.href)
    close()
  }

  if (!open) return null

  return (
    <div className="command-overlay">
      <div
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Busca global"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="command-input-row">
          <Search size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setActive((index) => Math.min(index + 1, Math.max(hits.length - 1, 0)))
              }
              if (e.key === "ArrowUp") {
                e.preventDefault()
                setActive((index) => Math.max(index - 1, 0))
              }
              if (e.key === "Enter" && hits[active]) go(hits[active])
            }}
            placeholder="Buscar cards, vagas, músicas, scripts e metas..."
            aria-label="Buscar em tudo"
          />
          <button className="btn-icon" onClick={close} aria-label="Fechar busca">
            <X size={18} />
          </button>
        </div>
        <div className="command-results">
          {!query.trim() && (
            <p className="command-empty">
              Digite para buscar. <kbd>Ctrl</kbd> + <kbd>K</kbd> abre e fecha; <kbd>Esc</kbd> fecha.
            </p>
          )}
          {query.trim() && loading && <p className="command-empty">Buscando...</p>}
          {query.trim() && !loading && hits.length === 0 && (
            <p className="command-empty">Nada encontrado para “{query.trim()}”.</p>
          )}
          {hits.map((hit, index) => {
            const Icon = hit.icon
            return (
              <button
                key={hit.key}
                className={`command-item${index === active ? " active" : ""}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => go(hit)}
              >
                <Icon size={16} />
                <span className="command-item-label">{hit.label}</span>
                <span className="command-item-hint">{hit.hint}</span>
                {index === active && <CornerDownLeft size={13} />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
