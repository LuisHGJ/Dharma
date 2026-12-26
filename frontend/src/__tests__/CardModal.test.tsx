import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import CardModal from "@/app/components/CardModal"
import { cardsApi, Card } from "@/lib/api"

vi.mock("@/lib/api", () => ({
  API_URL: "http://api.test",
  columnsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), reorder: vi.fn() },
  cardsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    move: vi.fn(),
    uploadCover: vi.fn(),
  },
  checklistsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    createItem: vi.fn(),
    updateItem: vi.fn(),
    deleteItem: vi.fn(),
    reorder: vi.fn(),
    reorderItems: vi.fn(),
  },
  labelsApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  settingsApi: { get: vi.fn(), set: vi.fn() },
}))

vi.mock("@hello-pangea/dnd", () => ({
  DragDropContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Droppable: ({ children }: { children: (provided: unknown, snapshot: unknown) => React.ReactNode }) =>
    children({ innerRef: vi.fn(), droppableProps: {}, placeholder: null }, { isDraggingOver: false }),
  Draggable: ({ children }: { children: (provided: unknown, snapshot: unknown) => React.ReactNode }) =>
    children({ innerRef: vi.fn(), draggableProps: {}, dragHandleProps: {} }, { isDragging: false }),
}))

const mockedUpdate = vi.mocked(cardsApi.update)

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    column_id: "col-1",
    title: "Título do card",
    cover_url: null,
    deadline: null,
    description: null,
    archived: false,
    position: 0,
    created_at: "2026-01-01T00:00:00",
    updated_at: "2026-01-01T00:00:00",
    checklists: [],
    labels: [],
    ...overrides,
  }
}

function renderModal(card: Card) {
  const utils = render(
    <CardModal card={card} onClose={vi.fn()} onUpdated={vi.fn()} onDeleted={vi.fn()} />
  )
  const rerenderCard = (next: Card) =>
    utils.rerender(
      <CardModal card={next} onClose={vi.fn()} onUpdated={vi.fn()} onDeleted={vi.fn()} />
    )
  return { ...utils, rerenderCard }
}

function getDescriptionField(): HTMLTextAreaElement {
  return screen.getByPlaceholderText("Adicione uma descrição...") as HTMLTextAreaElement
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedUpdate.mockResolvedValue(makeCard())
})

describe("CardModal - descrição (bug: descrição não está salvando)", () => {
  it("mostra a descrição vinda do servidor quando o card prop muda sem edições pendentes", () => {
    const { rerenderCard } = renderModal(makeCard({ description: "" }))
    expect(getDescriptionField()).toHaveValue("")

    rerenderCard(makeCard({ description: "salvo no servidor" }))

    expect(getDescriptionField()).toHaveValue("salvo no servidor")
  })

  it("não sobrescreve a edição em andamento quando o card prop muda", () => {
    const { rerenderCard } = renderModal(makeCard({ description: "" }))
    fireEvent.change(getDescriptionField(), { target: { value: "digitando agora" } })

    rerenderCard(makeCard({ description: "valor do servidor" }))

    expect(getDescriptionField()).toHaveValue("digitando agora")
  })

  it("salva a descrição digitada quando o campo perde o foco", async () => {
    renderModal(makeCard({ description: "" }))
    fireEvent.change(getDescriptionField(), { target: { value: "nova descrição" } })

    fireEvent.blur(getDescriptionField())

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        "card-1",
        expect.objectContaining({ description: "nova descrição" })
      )
    )
  })

  it("envia description: null quando a descrição é apagada (limpar deve persistir)", async () => {
    renderModal(makeCard({ description: "descrição antiga" }))
    fireEvent.change(getDescriptionField(), { target: { value: "" } })

    fireEvent.blur(getDescriptionField())

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        "card-1",
        expect.objectContaining({ description: null })
      )
    )
  })

  it("persiste alterações pendentes mesmo quando o modal é fechado sem blur", async () => {
    const { container } = renderModal(makeCard({ description: "" }))
    fireEvent.change(getDescriptionField(), { target: { value: "salve-me" } })

    const closeButton = container.querySelector(".modal-header .btn-icon") as HTMLElement
    fireEvent.click(closeButton)

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        "card-1",
        expect.objectContaining({ description: "salve-me" })
      )
    )
  })
})

describe("CardModal - fechamento (bug: fecha ao clicar fora)", () => {
  it("NÃO fecha quando o clique acontece fora do modal (no overlay)", () => {
    const onClose = vi.fn()
    const { container } = render(
      <CardModal card={makeCard()} onClose={onClose} onUpdated={vi.fn()} onDeleted={vi.fn()} />
    )
    const overlay = container.firstElementChild as HTMLElement

    fireEvent.click(overlay)

    expect(onClose).not.toHaveBeenCalled()
  })

  it("fecha pelo botão X", () => {
    const onClose = vi.fn()
    const { container } = render(
      <CardModal card={makeCard()} onClose={onClose} onUpdated={vi.fn()} onDeleted={vi.fn()} />
    )
    const closeButton = container.querySelector(".modal-header .btn-icon") as HTMLElement

    fireEvent.click(closeButton)

    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
