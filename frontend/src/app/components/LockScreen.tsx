"use client"

import { useCallback, useEffect, useState } from "react"
import { Lock } from "lucide-react"
import { settingsApi } from "@/lib/api"
import { PIN_KEY, UNLOCKED_KEY } from "./LockControls"

// Tela de bloqueio simples: pede o PIN salvo em settings antes de mostrar o app.
// Não protege a API (que não tem login); serve para afastar acesso casual.
export default function LockScreen({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true)
  const [pin, setPin] = useState("")
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState("")

  const check = useCallback(async () => {
    try {
      const res = await settingsApi.get(PIN_KEY)
      const hasPin = Boolean(res.value)
      const unlocked = window.sessionStorage.getItem(UNLOCKED_KEY) === "1"
      setLocked(hasPin && !unlocked)
    } catch {
      // sem API: não bloqueia, para o app nunca ficar preso
      setLocked(false)
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    check()
    const onLock = () => {
      setPin("")
      setError("")
      setLocked(true)
    }
    window.addEventListener("dharma-lock", onLock)
    return () => window.removeEventListener("dharma-lock", onLock)
  }, [check])

  const unlock = async (event: React.FormEvent) => {
    event.preventDefault()
    try {
      const res = await settingsApi.get(PIN_KEY)
      if (!res.value || res.value === pin) {
        window.sessionStorage.setItem(UNLOCKED_KEY, "1")
        setLocked(false)
        setPin("")
        setError("")
        return
      }
      setError("PIN incorreto.")
      setPin("")
    } catch {
      setError("Não foi possível conferir o PIN. Tente de novo.")
    }
  }

  if (checking || !locked) return <>{children}</>

  return (
    <>
      <div className="lock-screen" role="dialog" aria-modal="true" aria-label="Site bloqueado">
        <form className="lock-card" onSubmit={unlock}>
          <Lock size={28} className="lock-icon" />
          <h1>Dharma bloqueado</h1>
          <p>Digite o PIN para abrir.</p>
          <input
            type="password"
            inputMode="numeric"
            maxLength={8}
            autoFocus
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, ""))
              setError("")
            }}
            placeholder="PIN"
            aria-label="PIN"
          />
          {error && <span className="lock-error">{error}</span>}
          <button type="submit" className="btn-primary" disabled={pin.length < 4}>
            Abrir
          </button>
        </form>
      </div>
    </>
  )
}
