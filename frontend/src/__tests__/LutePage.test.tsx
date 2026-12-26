import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import LutePage from "@/app/lute/page"
import { applicationsApi, JobApplication } from "@/lib/api"

vi.mock("@/lib/api", () => ({
  applicationsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  jobSearchApi: { search: vi.fn() },
}))

const mockedList = vi.mocked(applicationsApi.list)
const mockedUpdate = vi.mocked(applicationsApi.update)
const mockedDelete = vi.mocked(applicationsApi.delete)

function makeApplication(overrides: Partial<JobApplication> = {}): JobApplication {
  return {
    id: "app-1",
    company: "Acme",
    role: "Dev Python",
    applied_date: "2026-12-01",
    stage: "aplicado",
    notes: null,
    created_at: "2026-12-01T00:00:00",
    updated_at: "2026-12-01T00:00:00",
    ...overrides,
  }
}

async function renderWithCard() {
  render(<LutePage />)
  // clicar no card (o texto da empresa) abre o modal
  fireEvent.click(await screen.findByText("Acme"))
  return screen.getByRole("dialog")
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedList.mockResolvedValue([makeApplication()])
})

describe("Lute · abrir o card no kanban", () => {
  it("abre o modal com os dados da candidatura ao clicar no card", async () => {
    const dialog = await renderWithCard()

    expect(within(dialog).getByLabelText("Empresa")).toHaveValue("Acme")
    expect(within(dialog).getByLabelText("Vaga")).toHaveValue("Dev Python")
    expect(within(dialog).getByLabelText("Data")).toHaveValue("2026-12-01")
    expect(within(dialog).getByLabelText("Etapa")).toHaveValue("aplicado")
  })

  it("fecha o modal pelo Esc sem salvar", async () => {
    const dialog = await renderWithCard()
    expect(dialog).toBeInTheDocument()

    fireEvent.keyDown(window, { key: "Escape" })

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it("salva as edições feitas no modal", async () => {
    mockedUpdate.mockResolvedValue(makeApplication({ company: "Acme Corp", stage: "aprovado" }))
    const dialog = await renderWithCard()

    fireEvent.change(within(dialog).getByLabelText("Empresa"), {
      target: { value: "Acme Corp" },
    })
    fireEvent.change(within(dialog).getByLabelText("Etapa"), {
      target: { value: "aprovado" },
    })
    fireEvent.change(within(dialog).getByLabelText("Observações"), {
      target: { value: "https://vaga.example/1" },
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "Salvar" }))

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith("app-1", {
        company: "Acme Corp",
        role: "Dev Python",
        applied_date: "2026-12-01",
        stage: "aprovado",
        notes: "https://vaga.example/1",
      })
    )
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  })

  it("exclui a candidatura a partir do modal, com Desfazer antes de apagar", async () => {
    mockedDelete.mockResolvedValue({ ok: true })
    const dialog = await renderWithCard()

    fireEvent.click(within(dialog).getByRole("button", { name: /Excluir/ }))

    // o modal abre a confirmação e some, para não sobrepor o ConfirmModal
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(await screen.findByText(/Tem certeza que deseja excluir/)).toBeInTheDocument()

    // a exclusão é adiada para o toast de Desfazer poder cancelar
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole("button", { name: "Confirmar" }))
      expect(screen.getByText("Desfazer")).toBeInTheDocument()
      expect(mockedDelete).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(6000)
      expect(mockedDelete).toHaveBeenCalledWith("app-1")
    } finally {
      vi.useRealTimers()
    }
  })
})
