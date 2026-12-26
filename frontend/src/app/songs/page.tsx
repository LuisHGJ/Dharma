"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Plus, Pencil, Trash2, ExternalLink, Search, Music } from "lucide-react"
import { songsApi, API_URL, Song } from "@/lib/api"
import ConfirmModal from "../components/ConfirmModal"
import Toast from "../components/Toast"
import { ListSkeleton, AppLoadError } from "../components/AppStatus"
import { useEscape } from "@/lib/useEscape"

const UNDO_MS = 6000

const BEAT_OPTIONS = [
  { value: "3", label: "3 tempos" },
  { value: "4", label: "4 tempos" },
]

export default function SongsPage() {
  const [songs, setSongs] = useState<Song[]>([])
  const [search, setSearch] = useState("")
  const [showForm, setShowForm] = useState(false)
  const [editingSong, setEditingSong] = useState<Song | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<Song | null>(null)
  const [formName, setFormName] = useState("")
  const [formBeat, setFormBeat] = useState<string>("4")
  const [formUrl, setFormUrl] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [undo, setUndo] = useState<Song | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const hasLoadedRef = useRef(false)
  const deleteTimerRef = useRef<number | null>(null)
  const pendingDeleteRef = useRef<string | null>(null)

  useEscape(() => setShowForm(false), showForm)
  useEscape(() => setDeleteConfirm(null), Boolean(deleteConfirm))

  const fetchSongs = useCallback(async () => {
    try {
      const data = await songsApi.list()
      setSongs(data)
      hasLoadedRef.current = true
      setLoadError(false)
    } catch {
      if (!hasLoadedRef.current) setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchSongs()
  }, [fetchSongs])

  // se sair da página antes do prazo do "Desfazer", conclui a exclusão na hora
  useEffect(() => {
    const flushPendingDelete = () => {
      if (deleteTimerRef.current) {
        window.clearTimeout(deleteTimerRef.current)
        deleteTimerRef.current = null
      }
      const id = pendingDeleteRef.current
      if (!id) return
      pendingDeleteRef.current = null
      // keepalive envia a exclusão mesmo ao fechar ou trocar de página
      fetch(`${API_URL}/songs/${id}`, { method: "DELETE", keepalive: true }).catch(() => {})
    }
    const handlePageHide = () => flushPendingDelete()
    window.addEventListener("pagehide", handlePageHide)
    return () => {
      window.removeEventListener("pagehide", handlePageHide)
      flushPendingDelete()
    }
  }, [])

  const filtered = songs.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase())
  )

  const openCreate = () => {
    setEditingSong(null)
    setFormName("")
    setFormBeat("4")
    setFormUrl("")
    setShowForm(true)
  }

  const openEdit = (song: Song) => {
    setEditingSong(song)
    setFormName(song.name)
    setFormBeat(song.beat)
    setFormUrl(song.youtube_url)
    setShowForm(true)
  }

  const handleSave = async () => {
    if (!formName.trim() || !formUrl.trim()) return

    if (editingSong) {
      await songsApi.update(editingSong.id, {
        name: formName.trim(),
        beat: formBeat,
        youtube_url: formUrl.trim(),
      })
    } else {
      await songsApi.create({
        name: formName.trim(),
        beat: formBeat,
        youtube_url: formUrl.trim(),
      })
    }

    setShowForm(false)
    fetchSongs()
  }

  // exclui da lista na hora e só chama a API depois do prazo do "Desfazer"
  const handleDelete = () => {
    if (!deleteConfirm) return
    const song = deleteConfirm
    setDeleteConfirm(null)
    setSongs((prev) => prev.filter((s) => s.id !== song.id))
    setUndo(song)
    if (deleteTimerRef.current) window.clearTimeout(deleteTimerRef.current)
    pendingDeleteRef.current = song.id
    deleteTimerRef.current = window.setTimeout(async () => {
      deleteTimerRef.current = null
      pendingDeleteRef.current = null
      try {
        await songsApi.delete(song.id)
      } catch {
        setToast("Não foi possível excluir a música.")
      }
      setUndo(null)
      fetchSongs()
    }, UNDO_MS)
  }

  const handleUndoSong = () => {
    if (deleteTimerRef.current) {
      window.clearTimeout(deleteTimerRef.current)
      deleteTimerRef.current = null
    }
    pendingDeleteRef.current = null
    setUndo(null)
    fetchSongs()
  }

  const handleRetry = () => {
    setLoadError(false)
    setLoading(true)
    fetchSongs()
  }

  if (loading || loadError) {
    return (
      <div className="songs-page">
        {loading ? <ListSkeleton rows={8} columns={4} /> : <AppLoadError onRetry={handleRetry} />}
      </div>
    )
  }

  return (
    <div className="songs-page">
      <header className="songs-header">
        <div className="songs-header-left">
          <Music size={24} />
          <h1>Músicas</h1>
        </div>
        <div className="songs-header-right">
          <div className="songs-search">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar música..."
            />
          </div>
          <button className="btn-primary" onClick={openCreate}>
            <Plus size={16} />
            Nova música
          </button>
        </div>
      </header>

      <div className="songs-table-wrapper">
        <table className="songs-table">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Batida</th>
              <th>Link</th>
              <th className="songs-actions-col"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="songs-empty">
                  {search ? "Nenhuma música encontrada" : "Nenhuma música cadastrada"}
                </td>
              </tr>
            ) : (
              filtered.map((song) => (
                <tr key={song.id}>
                  <td className="songs-name-cell">{song.name}</td>
                  <td>
                    <span className={`songs-beat-badge beat-${song.beat}`}>
                      {song.beat} tempos
                    </span>
                  </td>
                  <td>
                    <a
                      href={song.youtube_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="songs-link"
                    >
                      <ExternalLink size={14} />
                      Abrir no YouTube
                    </a>
                  </td>
                  <td className="songs-actions-cell">
                    <button className="btn-icon" onClick={() => openEdit(song)}>
                      <Pencil size={14} />
                    </button>
                    <button className="btn-icon btn-danger" onClick={() => setDeleteConfirm(song)}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="modal-overlay">
          <div className="modal songs-form-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{editingSong ? "Editar música" : "Nova música"}</h2>
              <button className="btn-icon" onClick={() => setShowForm(false)}>
                <span>&times;</span>
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Nome</label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Nome da música"
                  autoFocus
                />
              </div>
              <div className="form-group">
                <label>Batida</label>
                <div className="form-radio-group">
                  {BEAT_OPTIONS.map((opt) => (
                    <label key={opt.value} className="form-radio-label">
                      <input
                        type="radio"
                        name="beat"
                        value={opt.value}
                        checked={formBeat === opt.value}
                        onChange={() => setFormBeat(opt.value)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </div>
              <div className="form-group">
                <label>Link do YouTube</label>
                <input
                  type="url"
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=..."
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowForm(false)}>
                Cancelar
              </button>
              <button className="btn-primary" onClick={handleSave}>
                {editingSong ? "Salvar" : "Criar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteConfirm && (
        <ConfirmModal
          title="Deletar música"
          message={`Tem certeza que deseja deletar "${deleteConfirm.name}"?`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}
      {undo && (
        <Toast
          message={`Música "${undo.name}" excluída`}
          type="success"
          actionLabel="Desfazer"
          onAction={handleUndoSong}
          duration={UNDO_MS}
          onClose={() => setUndo(null)}
        />
      )}
      {toast && <Toast message={toast} type="error" onClose={() => setToast(null)} />}
    </div>
  )
}
