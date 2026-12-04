export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8008"

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  })
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Erro desconhecido" }))
    throw new Error(error.detail || "Erro na requisição")
  }
  return res.json()
}

// Types
export interface Column {
  id: string
  name: string
  position: number
  created_at: string
}

export interface ChecklistItem {
  id: string
  checklist_id: string
  text: string
  is_checked: boolean
  position: number
  created_at: string
}

export interface Checklist {
  id: string
  card_id: string
  name: string
  position: number
  created_at: string
  items: ChecklistItem[]
}

export interface Card {
  id: string
  column_id: string
  title: string
  cover_url: string | null
  deadline: string | null
  description: string | null
  position: number
  created_at: string
  updated_at: string
  checklists: Checklist[]
  labels: Label[]
}

export interface Label {
  id: string
  card_id: string
  name: string
  color: string
  created_at: string
}

// Columns
export const columnsApi = {
  list: () => request<Column[]>("/columns/"),
  create: (data: { name: string; position?: number }) =>
    request<Column>("/columns/", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { name?: string; position?: number }) =>
    request<Column>(`/columns/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/columns/${id}`, { method: "DELETE" }),
  reorder: (ordered_ids: string[]) =>
    request<{ ok: boolean }>("/columns/reorder", { method: "POST", body: JSON.stringify({ ordered_ids }) }),
}

// Cards
export const cardsApi = {
  list: (columnId?: string) => {
    const params = columnId ? `?column_id=${columnId}` : ""
    return request<Card[]>(`/cards/${params}`)
  },
  create: (data: { column_id: string; title: string; description?: string; deadline?: string }) =>
    request<Card>("/cards/", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { title?: string; description?: string | null; deadline?: string | null; cover_url?: string; position?: number }) =>
    request<Card>(`/cards/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/cards/${id}`, { method: "DELETE" }),
  move: (id: string, data: { column_id: string; position: number }) =>
    request<Card>(`/cards/${id}/move`, { method: "POST", body: JSON.stringify(data) }),
  uploadCover: async (id: string, file: File) => {
    const formData = new FormData()
    formData.append("file", file)
    const res = await fetch(`${API_URL}/cards/${id}/cover`, {
      method: "POST",
      body: formData,
    })
    if (!res.ok) throw new Error("Erro no upload")
    return res.json() as Promise<Card>
  },
}

// Checklists
export const checklistsApi = {
  list: (cardId: string) => request<Checklist[]>(`/cards/${cardId}/checklists`),
  create: (cardId: string, data: { name: string }) =>
    request<Checklist>(`/cards/${cardId}/checklists`, { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { name?: string }) =>
    request<Checklist>(`/checklists/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/checklists/${id}`, { method: "DELETE" }),
  createItem: (checklistId: string, data: { text: string }) =>
    request<ChecklistItem>(`/checklists/${checklistId}/items`, { method: "POST", body: JSON.stringify(data) }),
  updateItem: (id: string, data: { text?: string; is_checked?: boolean }) =>
    request<ChecklistItem>(`/checklist-items/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteItem: (id: string) =>
    request<{ ok: boolean }>(`/checklist-items/${id}`, { method: "DELETE" }),
  reorder: (ordered_ids: string[]) =>
    request<{ ok: boolean }>("/checklists/reorder", { method: "POST", body: JSON.stringify({ ordered_ids }) }),
  reorderItems: (ordered_ids: string[]) =>
    request<{ ok: boolean }>("/checklist-items/reorder", { method: "POST", body: JSON.stringify({ ordered_ids }) }),
}

// Backup
export const backupApi = {
  create: () => request<{ ok: boolean; filename: string }>("/backup/", { method: "POST" }),
  list: () => request<string[]>("/backup/"),
  download: (filename: string) => `${API_URL}/backup/download/${filename}`,
}

// Labels
export const labelsApi = {
  list: (cardId: string) => request<Label[]>(`/cards/${cardId}/labels`),
  create: (cardId: string, data: { name: string; color: string }) =>
    request<Label>(`/cards/${cardId}/labels`, { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { name?: string; color?: string }) =>
    request<Label>(`/labels/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/labels/${id}`, { method: "DELETE" }),
}

// Songs
export interface Song {
  id: string
  name: string
  beat: string
  youtube_url: string
  created_at: string
}

export const songsApi = {
  list: () => request<Song[]>("/songs/"),
  create: (data: { name: string; beat: string; youtube_url: string }) =>
    request<Song>("/songs/", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { name?: string; beat?: string; youtube_url?: string }) =>
    request<Song>(`/songs/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/songs/${id}`, { method: "DELETE" }),
}

// Candidaturas (Lute)
export interface JobApplication {
  id: string
  company: string
  role: string
  applied_date: string
  stage: string
  notes: string | null
  created_at: string
  updated_at: string
}

export const applicationsApi = {
  list: () => request<JobApplication[]>("/applications/"),
  create: (data: { company: string; role?: string; applied_date: string; stage?: string; notes?: string | null }) =>
    request<JobApplication>("/applications/", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { company?: string; role?: string; applied_date?: string; stage?: string; notes?: string | null }) =>
    request<JobApplication>(`/applications/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/applications/${id}`, { method: "DELETE" }),
}

// Busca de vagas (backend-br/vagas)
export interface JobSearchResult {
  number: number
  title: string
  company: string
  role: string
  url: string
  labels: string[]
  created_at: string
  summary?: string
  reason?: string
}

export interface JobSearchResponse {
  vagas: JobSearchResult[]
  resumo: string
  fonte: "ia" | "filtro"
  aviso: string
  labels: string[]
  total: number
}

export const jobSearchApi = {
  search: (labels: string[]) =>
    request<JobSearchResponse>("/job-search/", { method: "POST", body: JSON.stringify({ labels }) }),
}

// Goals
export interface Goal {
  id: string
  category_id: string
  name: string
  initial_value: number
  target_value: number
  current_value: number
  unit: string
  position: number
  created_at: string
}

export interface GoalCategory {
  id: string
  period_id: string
  name: string
  color: string
  position: number
  created_at: string
  goals: Goal[]
}

export interface GoalPeriod {
  id: string
  name: string
  start_date: string
  end_date: string
  created_at: string
  categories: GoalCategory[]
}

export const goalsApi = {
  listPeriods: () => request<GoalPeriod[]>("/goals/periods"),
  createPeriod: (data: { name: string; start_date: string; end_date: string }) =>
    request<GoalPeriod>("/goals/periods", { method: "POST", body: JSON.stringify(data) }),
  updatePeriod: (id: string, data: { name?: string; start_date?: string; end_date?: string }) =>
    request<GoalPeriod>(`/goals/periods/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deletePeriod: (id: string) =>
    request<{ ok: boolean }>(`/goals/periods/${id}`, { method: "DELETE" }),

  createCategory: (periodId: string, data: { name: string; color?: string }) =>
    request<GoalCategory>(`/goals/periods/${periodId}/categories`, { method: "POST", body: JSON.stringify(data) }),
  updateCategory: (id: string, data: { name?: string; color?: string }) =>
    request<GoalCategory>(`/goals/categories/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteCategory: (id: string) =>
    request<{ ok: boolean }>(`/goals/categories/${id}`, { method: "DELETE" }),

  createGoal: (categoryId: string, data: { name: string; initial_value?: number; target_value?: number; current_value?: number; unit?: string }) =>
    request<Goal>(`/goals/categories/${categoryId}/goals`, { method: "POST", body: JSON.stringify(data) }),
  updateGoal: (id: string, data: { name?: string; initial_value?: number; target_value?: number; current_value?: number; unit?: string }) =>
    request<Goal>(`/goals/goals/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteGoal: (id: string) =>
    request<{ ok: boolean }>(`/goals/goals/${id}`, { method: "DELETE" }),
}

// Settings
export const settingsApi = {
  get: (key: string) => request<{ key: string; value: string; updated_at: string | null }>(`/settings/${key}`),
  set: (key: string, value: string) =>
    request<{ key: string; value: string; updated_at: string }>(`/settings/${key}`, { method: "PUT", body: JSON.stringify({ value }) }),
}

// Scripts
export interface ScriptStep {
  id: string
  script_id: string
  text: string
  position: number
  created_at: string
}

export interface Script {
  id: string
  name: string
  created_at: string
  updated_at: string
  steps: ScriptStep[]
}

export const scriptsApi = {
  list: () => request<Script[]>("/scripts/"),
  create: (data: { name: string }) =>
    request<Script>("/scripts/", { method: "POST", body: JSON.stringify(data) }),
  update: (id: string, data: { name?: string }) =>
    request<Script>(`/scripts/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/scripts/${id}`, { method: "DELETE" }),
  createStep: (scriptId: string, data: { text: string }) =>
    request<ScriptStep>(`/scripts/${scriptId}/steps`, { method: "POST", body: JSON.stringify(data) }),
  updateStep: (stepId: string, data: { text?: string }) =>
    request<ScriptStep>(`/scripts/steps/${stepId}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteStep: (stepId: string) =>
    request<{ ok: boolean }>(`/scripts/steps/${stepId}`, { method: "DELETE" }),
}

// Pipeline Leads (OpenRouter + geração do PPTX)
export interface PipelineConfig {
  model: string
  has_key: boolean
  prompt_dir: string
}

export interface PipelineModel {
  id: string
  name: string
  max_tokens: number
}

export const pipelineApi = {
  config: () => request<PipelineConfig>("/pipeline/config"),
  models: () => request<{ models: PipelineModel[] }>("/pipeline/models"),
  // uma sessão por etapa: o backend recebe só o contexto daquela etapa
  step: (data: { step: 1 | 2 | 3; contexto: string; model?: string }) =>
    request<{ texto: string; model: string }>("/pipeline/step", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  // extração local (.txt/.md/.pdf/.docx): não passa pela OpenRouter
  extract: async (files: File[]) => {
    const formData = new FormData()
    files.forEach((f) => formData.append("files", f))
    const res = await fetch(`${API_URL}/pipeline/extract`, { method: "POST", body: formData })
    if (!res.ok) {
      const error = await res.json().catch(() => ({ detail: "Erro ao ler os arquivos" }))
      throw new Error(typeof error.detail === "string" ? error.detail : "Erro ao ler os arquivos")
    }
    return res.json() as Promise<{
      itens: { nome: string; texto: string }[]
      falhas: { nome: string; erro: string }[]
    }>
  },
  downloadPptx: async (data: { conteudo: unknown; nome?: string }) => {
    const res = await fetch(`${API_URL}/pipeline/pptx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    if (!res.ok) {
      const error = await res.json().catch(() => ({ detail: "Erro ao gerar o PPTX" }))
      throw new Error(typeof error.detail === "string" ? error.detail : "Erro ao gerar o PPTX")
    }
    const header = res.headers.get("Content-Disposition") || ""
    const match = header.match(/filename="?([^";]+)"?/)
    return { blob: await res.blob(), filename: match ? match[1] : "Proposta.pptx" }
  },
}
