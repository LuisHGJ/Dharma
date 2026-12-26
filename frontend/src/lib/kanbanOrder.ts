export type PositionedCard = {
  id: string
  column_id: string
  position: number
}

export type CardDropPlan = {
  movedId: string
  columnId: string
  position: number
  // nova posição de cada card da coluna de origem e da coluna de destino
  positions: Record<string, number>
  columnIds: Record<string, string>
}

/**
 * Calcula as posições depois de um arrasto no Kanban.
 *
 * As listas visíveis podem estar filtradas, então o índice do arrasto não é a
 * posição no banco. O card que está no índice de destino (âncora) define onde
 * o card arrastado entra na lista completa; as duas colunas são renumeradas.
 */
export function planCardDrop(
  allCards: PositionedCard[],
  visibleIds: (columnId: string) => string[],
  source: { columnId: string; index: number },
  destination: { columnId: string; index: number }
): CardDropPlan | null {
  const cardsOfColumn = (columnId: string) =>
    allCards
      .filter((c) => c.column_id === columnId)
      .sort((a, b) => a.position - b.position)

  const sourceVisible = visibleIds(source.columnId)
  const movedId = sourceVisible[source.index]
  if (!movedId) return null

  const sameColumn = source.columnId === destination.columnId
  // o índice de destino vale para a lista depois de tirar o card arrastado
  const destVisible = visibleIds(destination.columnId).filter((id) => id !== movedId)
  const destRemaining = cardsOfColumn(destination.columnId).filter((c) => c.id !== movedId)
  const anchorId = destVisible[destination.index]
  const lastVisibleId = destVisible[destVisible.length - 1]

  let targetIndex: number
  if (anchorId && anchorId !== movedId) {
    const anchorIndex = destRemaining.findIndex((c) => c.id === anchorId)
    targetIndex = anchorIndex >= 0 ? anchorIndex : destRemaining.length
  } else if (lastVisibleId) {
    targetIndex = destRemaining.findIndex((c) => c.id === lastVisibleId) + 1
  } else {
    targetIndex = destRemaining.length
  }

  const destOrder = [...destRemaining]
  destOrder.splice(targetIndex, 0, { id: movedId, column_id: destination.columnId, position: 0 })

  const positions: Record<string, number> = {}
  const columnIds: Record<string, string> = {}
  destOrder.forEach((c, index) => {
    positions[c.id] = index
    columnIds[c.id] = destination.columnId
  })
  if (!sameColumn) {
    cardsOfColumn(source.columnId)
      .filter((c) => c.id !== movedId)
      .forEach((c, index) => {
        positions[c.id] = index
      })
  }

  return { movedId, columnId: destination.columnId, position: targetIndex, positions, columnIds }
}
