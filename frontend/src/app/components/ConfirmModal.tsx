"use client"

import { useEscape } from "@/lib/useEscape"

interface ConfirmModalProps {
  title: string
  message: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmModal({ title, message, onConfirm, onCancel }: ConfirmModalProps) {
  useEscape(onCancel)

  return (
    <div className="modal-overlay">
      <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <p>{message}</p>
        <div className="confirm-modal-actions">
          <button className="btn-secondary" onClick={onCancel}>Cancelar</button>
          <button className="btn-primary btn-danger-solid" onClick={onConfirm}>Confirmar</button>
        </div>
      </div>
    </div>
  )
}
