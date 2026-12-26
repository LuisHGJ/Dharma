"use client"

import { useEffect, useState } from "react"
import { Lock, ShieldCheck } from "lucide-react"
import { settingsApi } from "@/lib/api"

export const PIN_KEY = "app-pin"
export const UNLOCKED_KEY = "dharma-unlocked"

// Bloco de PIN dentro do modal de configurações da sidebar.
export default function LockControls({
  onMessage,
}: {
  onMessage: (message: string, type: "success" | "error") => void
}) {
  const [hasPin, setHasPin] = useState(false)
  const [pin, setPin] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    settingsApi
      .get(PIN_KEY)
      .then((res) => setHasPin(Boolean(res.value)))
      .catch(() => {})
  }, [])

  const savePin = async () => {
    const value = pin.trim()
    if (!/^\d{4,8}$/.test(value)) {
      onMessage("O PIN precisa ter de 4 a 8 números.", "error")
      return
    }
    setSaving(true)
    try {
      await settingsApi.set(PIN_KEY, value)
      window.sessionStorage.setItem(UNLOCKED_KEY, "1")
      setHasPin(true)
      setPin("")
      onMessage("PIN salvo.", "success")
    } catch {
      onMessage("Não foi possível salvar o PIN.", "error")
    } finally {
      setSaving(false)
    }
  }

  const removePin = async () => {
    setSaving(true)
    try {
      await settingsApi.set(PIN_KEY, "")
      window.sessionStorage.removeItem(UNLOCKED_KEY)
      setHasPin(false)
      onMessage("PIN removido.", "success")
    } catch {
      onMessage("Não foi possível remover o PIN.", "error")
    } finally {
      setSaving(false)
    }
  }

  const lockNow = () => {
    window.sessionStorage.removeItem(UNLOCKED_KEY)
    window.dispatchEvent(new Event("dharma-lock"))
  }

  return (
    <div className="sidebar-security">
      <span className="sidebar-settings-title">
        <ShieldCheck size={14} /> PIN de acesso
      </span>
      <p className="sidebar-settings-hint">
        {hasPin
          ? "O site pede o PIN ao abrir. Ele fica guardado nas configurações."
          : "Sem PIN o site abre direto. Defina um PIN de 4 a 8 números para pedir na abertura."}
      </p>
      <div className="sidebar-security-row">
        <input
          type="password"
          inputMode="numeric"
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          placeholder={hasPin ? "Novo PIN" : "PIN (4 a 8 números)"}
          aria-label="PIN de acesso"
        />
        <button className="btn-primary btn-sm" onClick={savePin} disabled={saving}>
          {hasPin ? "Trocar" : "Definir"}
        </button>
      </div>
      {hasPin && (
        <div className="sidebar-security-actions">
          <button className="btn-secondary btn-sm" onClick={lockNow}>
            <Lock size={13} /> Bloquear agora
          </button>
          <button className="btn-secondary btn-sm btn-danger-text" onClick={removePin} disabled={saving}>
            Remover PIN
          </button>
        </div>
      )}
    </div>
  )
}
