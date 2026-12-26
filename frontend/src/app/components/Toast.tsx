"use client"

import { useEffect, useState } from "react"

interface ToastProps {
  message: string
  type: "success" | "error"
  onClose: () => void
  /** Rótulo de uma ação opcional, como "Desfazer". */
  actionLabel?: string
  onAction?: () => void
  /** Tempo total em ms antes de fechar (padrão 3000). */
  duration?: number
}

export default function Toast({ message, type, onClose, actionLabel, onAction, duration = 3000 }: ToastProps) {
  const [progress, setProgress] = useState(100)

  useEffect(() => {
    const interval = 50
    const step = (interval / duration) * 100

    const timer = setInterval(() => {
      setProgress((prev) => Math.max(0, prev - step))
    }, interval)

    return () => clearInterval(timer)
  }, [duration])

  // onClose dispara fora do updater: chamar setState do pai dentro do setProgress
  // faz o React avisar "Cannot update a component while rendering another".
  useEffect(() => {
    if (progress <= 0) onClose()
  }, [progress, onClose])

  return (
    <div className={`toast toast-${type}`}>
      <span className="toast-message">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            onAction()
            onClose()
          }}
        >
          {actionLabel}
        </button>
      )}
      <div className="toast-progress">
        <div className="toast-progress-bar" style={{ width: `${progress}%` }} />
      </div>
    </div>
  )
}
