import { fireEvent, render } from '@solidjs/testing-library'
import { flush } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

let shouldThrow = false

vi.mock('@/app/app-shell', () => ({
  AppShell: () => {
    if (shouldThrow) {
      throw new Error('render boom')
    }
    return <div data-testid="app-shell-ok">Ready</div>
  },
}))

const { default: App } = await import('@/app/app')

describe('App error boundary', () => {
  beforeEach(() => {
    shouldThrow = false
  })

  it('catches subtree render errors inside Errored and recovers on Retry', () => {
    shouldThrow = true
    const view = render(() => <App />)
    flush()

    expect(view.getByRole('alert')).toBeTruthy()
    expect(view.getByText('Something went wrong')).toBeTruthy()
    expect(view.getByText('render boom')).toBeTruthy()

    shouldThrow = false
    fireEvent.click(view.getByRole('button', { name: 'Retry' }))
    flush()

    expect(view.getByTestId('app-shell-ok').textContent).toBe('Ready')
  })
})
