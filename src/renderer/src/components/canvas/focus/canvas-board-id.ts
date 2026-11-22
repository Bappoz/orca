import React from 'react'

/** The board a surface renders; cards read it to tell their own board from a duplicate's. */
export const CanvasBoardIdContext = React.createContext<string | null>(null)

export function useCanvasBoardId(): string | null {
  return React.useContext(CanvasBoardIdContext)
}
