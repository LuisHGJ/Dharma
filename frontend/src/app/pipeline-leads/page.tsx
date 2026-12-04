"use client"

import { useEffect, useRef, useState } from "react"
import { Presentation, Play, Loader2, Download, Copy, Check, AlertTriangle, Paperclip, X } from "lucide-react"
import { pipelineApi, PipelineConfig, PipelineModel } from "@/lib/api"
import { AppLoader, AppLoadError } from "@/app/components/AppStatus"
import Toast from "@/app/components/Toast"

const PRECOS_PADRAO = "R$ 60 por hora, impostos de 15%"
const ACCEPT_ANEXO =
  ".txt,.md,.pdf,.docx,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"

type Running = 1 | 2 | 3 | null
type Inicio = "materiais" | "ficha" | "escopo"
type Campo = "materiais" | "ficha" | "escopo"

// Onde a pipeline começa: quem já tem a ficha ou o escopo não repete o caminho
const INICIOS: { id: Inicio; titulo: string; descricao: string }[] = [
  { id: "materiais", titulo: "Tenho só os materiais", descricao: "Roda as três etapas, do material ao .pptx." },
  { id: "ficha", titulo: "Já tenho a ficha de fatos", descricao: "Começa no escopo, sem rodar a etapa 1." },
  { id: "escopo", titulo: "Já tenho o escopo", descricao: "Vai direto para os slides." },
]

export default function PipelineLeadsPage() {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [config, setConfig] = useState<PipelineConfig | null>(null)
  const [models, setModels] = useState<PipelineModel[]>([])
  const [model, setModel] = useState("")
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null)

  // etapa 1: materiais -> ficha de fatos
  const [materiais, setMateriais] = useState("")
  const [ficha, setFicha] = useState("")
  // etapa 2: ficha + preços -> escopo
  const [precos, setPrecos] = useState(PRECOS_PADRAO)
  const [escopo, setEscopo] = useState("")
  // etapa 3: escopo -> JSON dos slides
  const [conteudo, setConteudo] = useState("")

  const [running, setRunning] = useState<Running>(null)
  const [building, setBuilding] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [anexos, setAnexos] = useState<string[]>([])  // nomes já inseridos
  // ponto de partida: pula as etapas anteriores, mas mantém as entradas à mão
  const [inicio, setInicio] = useState<Inicio>("materiais")
  const [mostrarAnteriores, setMostrarAnteriores] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const fichaRef = useRef<HTMLInputElement | null>(null)
  const escopoRef = useRef<HTMLInputElement | null>(null)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchConfig = async () => {
    try {
      const data = await pipelineApi.config()
      setConfig(data)
      setModel(data.model)
      setLoadError(false)
      // a lista de modelos é opcional: se falhar, fica só com o padrão
      try {
        const list = await pipelineApi.models()
        setModels(list.models)
      } catch {
        setModels([{ id: data.model, name: data.model, max_tokens: 0 }])
      }
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchConfig() }, [])

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
  }, [])

  const notify = (message: string, type: "success" | "error") => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    setToast({ message, type })
    timeoutRef.current = setTimeout(() => setToast(null), 4000)
  }

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
    } catch {
      notify("Não foi possível copiar", "error")
    }
  }

  const handleFiles = async (list: FileList | null, alvo: Campo = "materiais") => {
    if (!list || !list.length) return
    const files = Array.from(list)
    setUploading(true)
    try {
      const { itens, falhas } = await pipelineApi.extract(files)
      if (itens.length) {
        // na etapa 1 cada material entra com o rótulo que o prompt 1 pede;
        // nas etapas seguintes o arquivo é a própria ficha/escopo, sem rótulo
        const bloco =
          alvo === "materiais"
            ? itens.map((i) => `### Material: ${i.nome}\n${i.texto}`).join("\n\n")
            : itens.map((i) => i.texto).join("\n\n")
        const juntar = (prev: string) => (prev.trim() ? `${prev.trimEnd()}\n\n${bloco}` : bloco)
        if (alvo === "ficha") setFicha(juntar)
        else if (alvo === "escopo") setEscopo(juntar)
        else {
          setMateriais(juntar)
          setAnexos((prev) => [...prev, ...itens.map((i) => i.nome)])
        }
        const onde = alvo === "materiais" ? "a etapa 1" : alvo === "ficha" ? "a ficha de fatos" : "o escopo"
        notify(
          falhas.length
            ? `${itens.length} arquivo(s) adicionado(s) a ${onde}; ${falhas.length} falharam: ${falhas[0].erro}`
            : `${itens.length} arquivo(s) adicionado(s) a ${onde}.`,
          "success",
        )
      } else {
        notify(falhas.map((f) => `${f.nome}: ${f.erro}`).join(" | ") || "Nenhum texto encontrado nos arquivos.", "error")
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Erro ao ler os arquivos", "error")
    } finally {
      setUploading(false)
      for (const ref of [fileRef, fichaRef, escopoRef]) {
        if (ref.current) ref.current.value = ""
      }
    }
  }

  const removeAnexo = (nome: string) => {
    // remove o bloco correspondente da textarea e o nome da lista
    setMateriais((prev) => {
      const header = `### Material: ${nome}\n`
      const start = prev.indexOf(header)
      if (start === -1) return prev
      const fimBloco = prev.indexOf("\n\n### Material:", start + header.length)
      return (prev.slice(0, start) + (fimBloco === -1 ? "" : prev.slice(fimBloco + 2))).replace(/\n{3,}/g, "\n\n").trim()
    })
    setAnexos((prev) => prev.filter((n) => n !== nome))
  }

  const runStep = async (step: 1 | 2 | 3) => {
    const contexto =
      step === 1
        ? materiais.trim()
        : step === 2
          ? `${ficha.trim()}\n\nTabela de preços base: ${precos.trim()}`
          : escopo.trim()

    if (!contexto) {
      notify(
        step === 1
          ? "Cole ou anexe os materiais do lead para começar."
          : step === 2
            ? "Cole ou anexe a ficha de fatos (ou rode a etapa 1)."
            : "Cole ou anexe o escopo do projeto para gerar os slides.",
        "error",
      )
      return
    }

    setRunning(step)
    try {
      const result = await pipelineApi.step({ step, contexto, model })
      if (step === 1) setFicha(result.texto)
      else if (step === 2) setEscopo(result.texto)
      else setConteudo(result.texto)
      // quando o modelo escolhido está no limite, o backend responde com outro
      if (result.model !== model) setModel(result.model)
      notify(`Etapa ${step} concluída em ${result.model.split("/").pop()}`, "success")
    } catch (error) {
      notify(error instanceof Error ? error.message : "Erro ao rodar a etapa", "error")
    } finally {
      setRunning(null)
    }
  }

  const handleDownload = async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(conteudo)
    } catch {
      notify("A etapa 3 não é um JSON válido. Rode a etapa de novo ou corrija o conteúdo.", "error")
      return
    }

    setBuilding(true)
    try {
      const { blob, filename } = await pipelineApi.downloadPptx({ conteudo: parsed, nome: "Proposta" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      notify("Proposta gerada!", "success")
    } catch (error) {
      notify(error instanceof Error ? error.message : "Erro ao gerar o PPTX", "error")
    } finally {
      setBuilding(false)
    }
  }

  if (loading) return <div className="text-tool-page"><AppLoader /></div>
  if (loadError) {
    return (
      <div className="text-tool-page">
        <AppLoadError onRetry={() => { setLoadError(false); setLoading(true); fetchConfig() }} />
      </div>
    )
  }

  const busy = running !== null || building
  const jsonOk = (() => { try { JSON.parse(conteudo); return true } catch { return false } })()

  // etapas anteriores ao ponto de partida viram só entrada (sem rodar IA)
  const pular1 = inicio !== "materiais"
  const pular2 = inicio === "escopo"
  const recolher1 = pular1 && !mostrarAnteriores
  const recolher2 = pular2 && !mostrarAnteriores
  const puladas = [pular1 && "1", pular2 && "2"].filter(Boolean)

  return (
    <div className="text-tool-page pipeline-page">
      <header className="pipeline-head">
        <div className="pipeline-head-left">
          <span className="pipeline-head-icon"><Presentation size={20} /></span>
          <div>
            <h1>Pipeline Leads</h1>
            <p>Do material do lead à proposta em .pptx — três etapas independentes, cada uma recebe só a saída da anterior.</p>
          </div>
        </div>
        <div className="pipeline-model">
          <label className="text-tool-label" htmlFor="pipeline-model">Modelo</label>
          <select
            id="pipeline-model"
            className="text-tool-select"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            disabled={busy}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>
      </header>

      {config && !config.has_key && (
        <div className="pipeline-warning">
          <AlertTriangle size={16} />
          <span>
            Chave da OpenRouter não encontrada. Adicione <code>OPENROUTER_API_KEY</code> em{" "}
            <code>backend/.env</code> e reinicie a API.
          </span>
        </div>
      )}

      <section className="pipeline-start">
        <div className="pipeline-start-head">
          <span className="text-tool-panel-title">Ponto de partida</span>
          <span className="text-tool-hint">Já tem a ficha ou o escopo? Cole ou anexe o arquivo na etapa e siga de onde parou.</span>
        </div>
        <div className="pipeline-options">
          {INICIOS.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-pressed={inicio === i.id}
              className={inicio === i.id ? "pipeline-opt active" : "pipeline-opt"}
              onClick={() => {
                setInicio(i.id)
                setMostrarAnteriores(false)
              }}
              disabled={busy}
            >
              <span className="pipeline-opt-title"><span className="pipeline-opt-dot" />{i.titulo}</span>
              <span className="pipeline-opt-desc">{i.descricao}</span>
            </button>
          ))}
        </div>
        {puladas.length > 0 && (
          <div className="pipeline-pulado">
            <span>
              {puladas.length === 1 ? "Etapa" : "Etapas"} {puladas.join(" e ")}{" "}
              {puladas.length === 1 ? "não será executada" : "não serão executadas"} — a entrada continua disponível
              para colar ou anexar.
            </span>
            <button
              type="button"
              className="pipeline-link"
              onClick={() => setMostrarAnteriores((v) => !v)}
              disabled={busy}
            >
              {mostrarAnteriores ? "Ocultar etapas anteriores" : "Mostrar etapas anteriores"}
            </button>
          </div>
        )}
      </section>

      {/* Etapa 1 */}
      <section className={recolher1 ? "pipeline-step pulada" : "pipeline-step"}>
        <div className="pipeline-step-head">
          <span className="pipeline-step-badge">1</span>
          <div className="pipeline-step-title">
            <h2>
              {recolher1 ? "Ficha de fatos" : "Extrair fatos"}
              {recolher1 && <span className="pipeline-tag">pulada</span>}
            </h2>
            <p>
              {recolher1
                ? "Traga a ficha que você já tem — a etapa 1 não precisa ser rodada."
                : "Materiais do lead → ficha de fatos com fonte, status e contradições."}
            </p>
          </div>
          {!recolher1 && (
            <div className="pipeline-step-actions">
              <button
                className="btn-primary btn-sm"
                onClick={() => runStep(1)}
                disabled={busy || !materiais.trim()}
              >
                {running === 1 ? <Loader2 size={14} className="app-status-spinner" /> : <Play size={14} />}
                {running === 1 ? "Extraindo..." : "Extrair fatos"}
              </button>
            </div>
          )}
        </div>

        <div className={recolher1 ? "text-tool-grid pipeline-grid-single" : "text-tool-grid"}>
          {!recolher1 && (
            <div className="text-tool-panel">
              <div className="text-tool-panel-header">
                <span className="text-tool-panel-title">Materiais do lead</span>
                <div className="text-tool-panel-actions">
                  <button
                    className="btn-secondary btn-sm"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy || uploading}
                    title="Anexar .txt, .md, .pdf ou .docx"
                  >
                    {uploading ? <Loader2 size={14} className="app-status-spinner" /> : <Paperclip size={14} />}
                    {uploading ? "Lendo..." : "Anexar"}
                  </button>
                </div>
              </div>
              {anexos.length > 0 && (
                <div className="pipeline-anexos">
                  {anexos.map((nome) => (
                    <span key={nome} className="pipeline-anexo">
                      {nome}
                      <button className="btn-icon" title="Remover" onClick={() => removeAnexo(nome)} disabled={busy}>
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <textarea
                className="text-tool-textarea"
                value={materiais}
                onChange={(e) => setMateriais(e.target.value)}
                placeholder={"Cole aqui as notas da reunião, o relatório do protótipo e a ficha da empresa...\n\nCada material pode ter um rótulo, ex.: \"Nota de reunião:\""}
                disabled={busy}
              />
            </div>
          )}

          <div className="text-tool-panel">
            <div className="text-tool-panel-header">
              <span className="text-tool-panel-title">Ficha de fatos</span>
              <div className="text-tool-panel-actions">
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => fichaRef.current?.click()}
                  disabled={busy || uploading}
                  title="Anexar a ficha de fatos (.txt, .md, .pdf, .docx)"
                >
                  {uploading ? <Loader2 size={14} className="app-status-spinner" /> : <Paperclip size={14} />}
                  {uploading ? "Lendo..." : "Anexar"}
                </button>
                <button
                  className="btn-icon"
                  title="Copiar"
                  onClick={() => handleCopy(ficha, "ficha")}
                  disabled={!ficha}
                >
                  {copied === "ficha" ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <textarea
              className="text-tool-textarea"
              value={ficha}
              onChange={(e) => setFicha(e.target.value)}
              placeholder={
                pular1
                  ? "Cole aqui a ficha de fatos que você já tem ou anexe o arquivo (.md, .txt, .pdf, .docx)."
                  : "A ficha de fatos aparece aqui. Edite antes de seguir para a etapa 2."
              }
              disabled={busy}
            />
          </div>
        </div>
      </section>

      {/* Etapa 2 */}
      <section className={recolher2 ? "pipeline-step pulada" : "pipeline-step"}>
        <div className="pipeline-step-head">
          <span className="pipeline-step-badge">2</span>
          <div className="pipeline-step-title">
            <h2>
              {recolher2 ? "Escopo do projeto" : "Gerar escopo"}
              {recolher2 && <span className="pipeline-tag">pulada</span>}
            </h2>
            <p>
              {recolher2
                ? "Use o escopo que você já tem — nenhuma etapa anterior precisa rodar."
                : "Ficha de fatos → documento de escopo no padrão Mentto (11 seções)."}
            </p>
          </div>
          {!recolher2 && (
            <div className="pipeline-step-actions">
              <button
                className="btn-primary btn-sm"
                onClick={() => runStep(2)}
                disabled={busy || !ficha.trim()}
              >
                {running === 2 ? <Loader2 size={14} className="app-status-spinner" /> : <Play size={14} />}
                {running === 2 ? "Gerando..." : "Gerar escopo"}
              </button>
            </div>
          )}
        </div>

        <div className="pipeline-step-body">
          {!recolher2 && (
            <div className="pipeline-field">
              <label className="text-tool-label" htmlFor="pipeline-precos">Tabela de preços base</label>
              <input
                id="pipeline-precos"
                className="text-tool-input"
                value={precos}
                onChange={(e) => setPrecos(e.target.value)}
                disabled={busy}
              />
            </div>
          )}

          <div className="text-tool-panel">
            <div className="text-tool-panel-header">
              <span className="text-tool-panel-title">Escopo</span>
              <div className="text-tool-panel-actions">
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => escopoRef.current?.click()}
                  disabled={busy || uploading}
                  title="Anexar o escopo pronto (.txt, .md, .pdf, .docx)"
                >
                  {uploading ? <Loader2 size={14} className="app-status-spinner" /> : <Paperclip size={14} />}
                  {uploading ? "Lendo..." : "Anexar"}
                </button>
                <button
                  className="btn-icon"
                  title="Copiar"
                  onClick={() => handleCopy(escopo, "escopo")}
                  disabled={!escopo}
                >
                  {copied === "escopo" ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <textarea
              className="text-tool-textarea"
              value={escopo}
              onChange={(e) => setEscopo(e.target.value)}
              placeholder={
                pular2
                  ? "Cole aqui o escopo do projeto que você já tem ou anexe o arquivo (.md, .txt, .pdf, .docx)."
                  : "O escopo completo aparece aqui. Revise os números e os A DEFINIR antes de seguir."
              }
              disabled={busy}
            />
          </div>
        </div>
      </section>

      {/* Etapa 3 */}
      <section className="pipeline-step">
        <div className="pipeline-step-head">
          <span className="pipeline-step-badge">3</span>
          <div className="pipeline-step-title">
            <h2>Montar os slides</h2>
            <p>Escopo → JSON dos 13 slides da proposta comercial.</p>
          </div>
          <div className="pipeline-step-actions">
            <button
              className="btn-primary btn-sm"
              onClick={() => runStep(3)}
              disabled={busy || !escopo.trim()}
            >
              {running === 3 ? <Loader2 size={14} className="app-status-spinner" /> : <Play size={14} />}
              {running === 3 ? "Montando..." : "Gerar slides"}
            </button>
          </div>
        </div>

        <div className="text-tool-panel">
          <div className="text-tool-panel-header">
            <span className="text-tool-panel-title">Conteúdo dos slides (JSON)</span>
            <div className="text-tool-panel-actions">
              {conteudo && (
                <span className={jsonOk ? "pipeline-status ok" : "pipeline-status bad"}>
                  <span className="pipeline-status-dot" />
                  {jsonOk ? "JSON válido" : "JSON inválido"}
                </span>
              )}
              <button
                className="btn-icon"
                title="Copiar"
                onClick={() => handleCopy(conteudo, "conteudo")}
                disabled={!conteudo}
              >
                {copied === "conteudo" ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>
          <textarea
            className="text-tool-textarea pipeline-json"
            value={conteudo}
            onChange={(e) => setConteudo(e.target.value)}
            placeholder="O JSON dos slides aparece aqui. Você pode corrigir à mão antes de gerar o arquivo."
            disabled={busy}
          />
          <div className="pipeline-footer">
            <span className="text-tool-hint">
              Gera o arquivo a partir do modelo: o investimento, a manutenção recorrente, o roadmap e o encerramento. O texto é ajustado para caber nos quadros.
            </span>
            <button className="btn-primary" onClick={handleDownload} disabled={busy || !jsonOk}>
              {building ? <Loader2 size={14} className="app-status-spinner" /> : <Download size={14} />}
              {building ? "Gerando..." : "Baixar proposta (.pptx)"}
            </button>
          </div>
        </div>
      </section>

      {/* inputs de arquivo compartilhados (acionados pelos botões "Anexar") */}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ACCEPT_ANEXO}
        style={{ display: "none" }}
        onChange={(e) => handleFiles(e.target.files, "materiais")}
      />
      <input
        ref={fichaRef}
        type="file"
        multiple
        accept={ACCEPT_ANEXO}
        style={{ display: "none" }}
        onChange={(e) => handleFiles(e.target.files, "ficha")}
      />
      <input
        ref={escopoRef}
        type="file"
        multiple
        accept={ACCEPT_ANEXO}
        style={{ display: "none" }}
        onChange={(e) => handleFiles(e.target.files, "escopo")}
      />

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
