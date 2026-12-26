"use client"

import { Loader2, WifiOff } from "lucide-react"

export function AppLoader() {
  return (
    <div className="app-status">
      <Loader2 size={32} className="app-status-spinner" />
      <p className="app-status-title">Conectando com o servidor...</p>
      <p className="app-status-text">
        Se a API estiver dormindo, pode levar até 1 minuto para ela acordar.
      </p>
    </div>
  )
}

export function AppLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="app-status">
      <WifiOff size={32} className="app-status-icon" />
      <p className="app-status-title">Não foi possível conectar com a API</p>
      <p className="app-status-text">
        Ela pode estar acordando ou fora do ar. Aguarde alguns segundos e tente novamente.
      </p>
      <button className="btn-primary" onClick={onRetry}>
        Tentar novamente
      </button>
    </div>
  )
}

/** Esqueleto de uma lista/tabela: mostra o formato antes dos dados chegarem. */
export function ListSkeleton({ rows = 6, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="skeleton" aria-hidden="true">
      <div className="skeleton-row skeleton-row-head">
        {Array.from({ length: columns }).map((_, index) => (
          <span key={index} className="skeleton-block skeleton-head" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, row) => (
        <div key={row} className="skeleton-row">
          {Array.from({ length: columns }).map((_, column) => (
            <span key={column} className="skeleton-block" />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Esqueleto do Kanban: quatro colunas com alguns cards. */
export function BoardSkeleton() {
  return (
    <div className="skeleton-board" aria-hidden="true">
      {Array.from({ length: 4 }).map((_, column) => (
        <div key={column} className="skeleton-column">
          <span className="skeleton-block skeleton-head" />
          {Array.from({ length: 3 }).map((_, card) => (
            <span key={card} className="skeleton-block skeleton-card" />
          ))}
        </div>
      ))}
    </div>
  )
}
