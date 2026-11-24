// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { useFocusAfterEdit } from './use-focus-after-edit'

function Harness({
  editing,
  withNode
}: {
  editing: boolean
  withNode: boolean
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useFocusAfterEdit(ref, editing)
  const inner = (
    <div ref={ref}>{editing ? <button data-testid="decision">Overwrite</button> : null}</div>
  )
  return (
    <div className="react-flow" tabIndex={-1} data-testid="canvas">
      {withNode ? (
        <div className="react-flow__node" tabIndex={0} data-testid="node">
          {inner}
        </div>
      ) : (
        inner
      )}
    </div>
  )
}

afterEach(cleanup)

describe('useFocusAfterEdit', () => {
  it('moves focus to the node when the edit ends from a decision', () => {
    const view = render(<Harness editing withNode />)
    view.getByTestId('decision').focus()
    view.rerender(<Harness editing={false} withNode />)
    expect(document.activeElement).toBe(view.getByTestId('node'))
  })

  it('falls back to the canvas root when the node element is gone', () => {
    const view = render(<Harness editing withNode={false} />)
    view.getByTestId('decision').focus()
    view.rerender(<Harness editing={false} withNode={false} />)
    expect(document.activeElement).toBe(view.getByTestId('canvas'))
  })

  it('leaves focus alone when it is already somewhere real', () => {
    const view = render(<Harness editing withNode />)
    const outside = document.createElement('input')
    document.body.append(outside)
    outside.focus()
    view.rerender(<Harness editing={false} withNode />)
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })
})
