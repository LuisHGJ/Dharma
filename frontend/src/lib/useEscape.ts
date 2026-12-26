"use client"

import { useEffect } from "react"

// Fecha o modal com Esc. `enabled` evita que um modal fechado capture a tecla.
export function useEscape(onClose: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose, enabled])
}
