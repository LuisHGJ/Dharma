import { describe, expect, it } from "vitest"
import { planCardDrop, PositionedCard } from "@/lib/kanbanOrder"

const card = (id: string, column_id: string, position: number): PositionedCard => ({
  id,
  column_id,
  position,
})

describe("planCardDrop", () => {
  it("usa a posição real mesmo com cards escondidos pelo filtro", () => {
    const cards = [
      card("a", "backlog", 0),
      card("b", "backlog", 1),
      card("c", "backlog", 2),
      card("x", "todo", 0),
      card("y", "todo", 1),
      card("z", "todo", 2),
    ]
    // filtro esconde "b" e "y"
    const visible = (columnId: string) =>
      cards
        .filter((c) => c.column_id === columnId && c.id !== "b" && c.id !== "y")
        .sort((p, q) => p.position - q.position)
        .map((c) => c.id)

    // arrasta "a" para o topo de "todo" (antes de "x")
    const plan = planCardDrop(cards, visible, { columnId: "backlog", index: 0 }, { columnId: "todo", index: 0 })

    expect(plan).not.toBeNull()
    expect(plan!.position).toBe(0)
    expect(plan!.positions).toEqual({ a: 0, x: 1, y: 2, z: 3, b: 0, c: 1 })
    expect(plan!.columnIds.a).toBe("todo")
  })

  it("solta no fim depois do último card visível, mantendo os ocultos no lugar", () => {
    const cards = [
      card("x", "todo", 0),
      card("y", "todo", 1),
      card("z", "todo", 2),
      card("a", "backlog", 0),
    ]
    // filtro esconde "y"
    const visible = (columnId: string) =>
      cards
        .filter((c) => c.column_id === columnId && c.id !== "y")
        .sort((p, q) => p.position - q.position)
        .map((c) => c.id)

    const plan = planCardDrop(cards, visible, { columnId: "backlog", index: 0 }, { columnId: "todo", index: 2 })

    expect(plan!.position).toBe(3)
    expect(plan!.positions).toEqual({ x: 0, y: 1, z: 2, a: 3 })
  })

  it("arrasta para o fim da mesma coluna sem âncora", () => {
    const cards = [card("a", "todo", 0), card("b", "todo", 1), card("c", "todo", 2)]
    const plan = planCardDrop(cards, () => ["a", "b", "c"], { columnId: "todo", index: 0 }, { columnId: "todo", index: 2 })

    expect(plan!.position).toBe(2)
    expect(plan!.positions).toEqual({ b: 0, c: 1, a: 2 })
  })

  it("reordena na mesma coluna com filtro ativo", () => {
    const cards = [
      card("a", "todo", 0),
      card("b", "todo", 1),
      card("c", "todo", 2),
    ]
    // filtro esconde "b"
    const visible = () => ["a", "c"]

    // arrasta "c" para antes de "a"
    const plan = planCardDrop(cards, visible, { columnId: "todo", index: 1 }, { columnId: "todo", index: 0 })

    expect(plan!.position).toBe(0)
    expect(plan!.positions).toEqual({ c: 0, a: 1, b: 2 })
  })
})
