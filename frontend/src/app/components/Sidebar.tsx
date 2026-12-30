"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  LayoutGrid,
  Briefcase,
  Database,
  Music,
  Target,
  ScrollText,
  Eraser,
  Wand2,
  Presentation,
  SlidersHorizontal,
  DollarSign,
  Code2,
  X,
  ChevronUp,
  ChevronDown,
  Menu,
} from "lucide-react"
import { backupApi, settingsApi } from "@/lib/api"
import Toast from "./Toast"
import LockControls from "./LockControls"

const NAV_ITEMS = [
  { href: "/", label: "Kanban", icon: LayoutGrid },
  { href: "/lute", label: "Lute", icon: Briefcase },
  { href: "/goals", label: "Metas", icon: Target },
  { href: "/songs", label: "Músicas", icon: Music },
  { href: "/relatorio-gt", label: "Relatório GT", icon: Wand2 },
  { href: "/pipeline-leads", label: "Pipeline Leads", icon: Presentation },
  { href: "/financeiro", label: "Financeiro", icon: DollarSign },
  { href: "/leetcode", label: "LeetCode", icon: Code2 },
  { href: "/scripts", label: "Scripts", icon: ScrollText },
  { href: "/limpar-texto", label: "Limpar texto", icon: Eraser },
]

// chaves na tabela settings (API) e no navegador (fallback e resposta imediata)
const HIDDEN_KEY = "sidebar-hidden-items"
const HIDDEN_STORAGE = "dharma-sidebar-hidden"
const ORDER_KEY = "sidebar-order-items"
const ORDER_STORAGE = "dharma-sidebar-order"

function parseHidden(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    return data.filter((href): href is string => NAV_ITEMS.some((item) => item.href === href))
  } catch {
    return []
  }
}

// aceita só caminhos conhecidos e completa os que faltarem (item novo no menu)
function parseOrder(raw: string | null | undefined): string[] {
  const known = NAV_ITEMS.map((item) => item.href)
  let saved: string[] = []
  if (raw) {
    try {
      const data = JSON.parse(raw)
      if (Array.isArray(data)) saved = data.filter((href): href is string => known.includes(href))
    } catch {
      saved = []
    }
  }
  const missing = known.filter((href) => !saved.includes(href))
  return [...saved, ...missing]
}

export default function Sidebar() {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [hidden, setHidden] = useState<string[]>([])
  const [order, setOrder] = useState<string[]>(NAV_ITEMS.map((item) => item.href))
  const [ready, setReady] = useState(false)

  // carrega as preferências: primeiro o navegador, depois a tabela settings
  useEffect(() => {
    setHidden(parseHidden(window.localStorage.getItem(HIDDEN_STORAGE)))
    setOrder(parseOrder(window.localStorage.getItem(ORDER_STORAGE)))
    // só desenha o menu depois de ler as preferências: evita mostrar itens ocultos por um instante
    setReady(true)
    settingsApi
      .get(HIDDEN_KEY)
      .then((res) => {
        const saved = parseHidden(res.value)
        setHidden(saved)
        window.localStorage.setItem(HIDDEN_STORAGE, JSON.stringify(saved))
      })
      .catch(() => {
        // sem API: segue com o que está no navegador
      })
    settingsApi
      .get(ORDER_KEY)
      .then((res) => {
        if (!res.value) return
        const saved = parseOrder(res.value)
        setOrder(saved)
        window.localStorage.setItem(ORDER_STORAGE, JSON.stringify(saved))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [settingsOpen])

  // fecha o menu lateral ao trocar de página
  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  const saveHidden = (next: string[]) => {
    setHidden(next)
    window.localStorage.setItem(HIDDEN_STORAGE, JSON.stringify(next))
    settingsApi
      .set(HIDDEN_KEY, JSON.stringify(next))
      .catch(() => setToast({ message: "Preferência salva só neste navegador", type: "error" }))
  }

  const saveOrder = (next: string[]) => {
    setOrder(next)
    window.localStorage.setItem(ORDER_STORAGE, JSON.stringify(next))
    settingsApi
      .set(ORDER_KEY, JSON.stringify(next))
      .catch(() => setToast({ message: "Ordem salva só neste navegador", type: "error" }))
  }

  const toggleItem = (href: string) => {
    saveHidden(hidden.includes(href) ? hidden.filter((h) => h !== href) : [...hidden, href])
  }

  const moveItem = (href: string, direction: -1 | 1) => {
    const index = order.indexOf(href)
    const target = index + direction
    if (index < 0 || target < 0 || target >= order.length) return
    const next = [...order]
    ;[next[index], next[target]] = [next[target], next[index]]
    saveOrder(next)
  }

  const handleBackup = async () => {
    try {
      const { filename } = await backupApi.create()
      // baixa o arquivo gerado para o PC
      const res = await fetch(backupApi.download(filename))
      if (!res.ok) throw new Error("Falha no download")
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setToast({ message: "Backup criado e baixado!", type: "success" })
    } catch {
      setToast({ message: "Erro ao criar backup", type: "error" })
    }
  }

  const orderedItems = order
    .map((href) => NAV_ITEMS.find((item) => item.href === href))
    .filter((item): item is (typeof NAV_ITEMS)[number] => Boolean(item))

  return (
    <>
      <button
        type="button"
        className="sidebar-mobile-toggle"
        aria-label="Abrir menu"
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen((open) => !open)}
      >
        {mobileOpen ? <X size={20} /> : <Menu size={20} />}
      </button>
      {mobileOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Fechar menu"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside className={`sidebar${collapsed ? " collapsed" : ""}${mobileOpen ? " mobile-open" : ""}`}>
        <button className="sidebar-logo" onClick={() => setCollapsed(!collapsed)}>
          <img src="/dharma.webp" alt="Dharma" className="sidebar-logo-img" />
          {!collapsed && <span className="sidebar-logo-text">Dharma</span>}
        </button>
        <nav className="sidebar-nav">
          {ready &&
            orderedItems
            .filter((item) => !hidden.includes(item.href))
            .map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  className={`sidebar-item${pathname === item.href ? " active" : ""}`}
                >
                  <Icon size={20} />
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              )
            })}
        </nav>
        <div className="sidebar-bottom">
          <button
            className="sidebar-item sidebar-btn"
            onClick={() => setSettingsOpen(true)}
            title="Configurações da sidebar"
          >
            <SlidersHorizontal size={20} />
            {!collapsed && <span>Configurações</span>}
          </button>
          <button className="sidebar-item sidebar-btn" onClick={handleBackup} title="Backup">
            <Database size={20} />
            {!collapsed && <span>Backup</span>}
          </button>
        </div>
        {settingsOpen && (
          <div className="modal-overlay">
            <div
              className="modal sidebar-settings-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Configurações da sidebar"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="modal-header">
                <h2>Configurações</h2>
                <button
                  className="btn-icon"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Fechar"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="modal-body">
                <p className="sidebar-settings-hint">
                  Marque os itens que devem aparecer na barra lateral. Use as setas para mudar a ordem.
                </p>
                <div className="sidebar-settings-list">
                  {orderedItems.map((item, index) => {
                    const Icon = item.icon
                    return (
                      <div key={item.href} className="sidebar-settings-row">
                        <Icon size={18} />
                        <span>{item.label}</span>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Mover para cima"
                          disabled={index === 0}
                          onClick={() => moveItem(item.href, -1)}
                        >
                          <ChevronUp size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Mover para baixo"
                          disabled={index === orderedItems.length - 1}
                          onClick={() => moveItem(item.href, 1)}
                        >
                          <ChevronDown size={15} />
                        </button>
                        <input
                          type="checkbox"
                          className="sidebar-settings-check"
                          aria-label={`Mostrar ${item.label}`}
                          checked={!hidden.includes(item.href)}
                          onChange={() => toggleItem(item.href)}
                        />
                      </div>
                    )
                  })}
                </div>
                <LockControls onMessage={(message, type) => setToast({ message, type })} />
              </div>
              <div className="modal-footer">
                <button className="btn-secondary" onClick={() => saveHidden([])}>
                  Mostrar tudo
                </button>
                <button className="btn-primary" onClick={() => setSettingsOpen(false)}>
                  Concluir
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </>
  )
}
