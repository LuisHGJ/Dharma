import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import KanbanBoard from "@/app/components/KanbanBoard"
import { cardsApi, columnsApi, settingsApi, Card, Column } from "@/lib/api"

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

const mockedColumnsList = vi.mocked(columnsApi.list)
const mockedCardsList = vi.mocked(cardsApi.list)
const mockedUpdate = vi.mocked(cardsApi.update)
const mockedSettingsGet = vi.mocked(settingsApi.get)

const column: Column = {
  id: "col-1",
  name: "Backlog",
  position: 0,
  created_at: "2026-01-01T00:00:00",
}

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

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedColumnsList.mockResolvedValue([column])
  mockedSettingsGet.mockResolvedValue({ key: "kanban-wallpaper", value: "", updated_at: null })
})

describe("KanbanBoard - ciclo de vida do modal", () => {
  it("não reabre o modal sozinho quando o usuário fecha durante o salvamento", async () => {
    const card = makeCard({ description: "" })
    const savedCard: Card = { ...card, description: "digitando agora" }
    mockedCardsList.mockResolvedValueOnce([card]).mockResolvedValue([savedCard])

    const save = deferred<Card>()
    mockedUpdate.mockReturnValue(save.promise)

    render(<KanbanBoard />)

    const title = await screen.findByText("Título do card")
    fireEvent.click(title)
    expect(document.querySelector(".trello-modal")).toBeInTheDocument()

    const description = screen.getByPlaceholderText(
      "Adicione uma descrição..."
    ) as HTMLTextAreaElement
    fireEvent.change(description, { target: { value: "digitando agora" } })
    fireEvent.blur(description)

    // usuário fecha o modal enquanto o PATCH ainda está em andamento
    const closeButton = document.querySelector(".modal-header .btn-icon") as HTMLElement
    fireEvent.click(closeButton)
    expect(document.querySelector(".trello-modal")).not.toBeInTheDocument()

    save.resolve(savedCard)

    // espera a busca de atualização do quadro terminar e o React assentar
    await waitFor(() => expect(mockedColumnsList.mock.calls.length).toBeGreaterThanOrEqual(2))
    await act(async () => {})

    expect(document.querySelector(".trello-modal")).not.toBeInTheDocument()
  })
})
