import { act, fireEvent, render, screen } from '@testing-library/react'
import AuthNotify from './AuthNotify'

// The sign-in pages draw the same toast as the rest of the app (Notify.js).
// The look is the thing under test, so the test reads the toast's classes.
/* eslint-disable testing-library/no-node-access */
test('error and success use the app toast, close on a timer and by the button', () => {
    jest.useFakeTimers()
    const onClose = jest.fn()
    const { rerender } = render(<AuthNotify message='The email could not be sent.' type='error' onClose={onClose} />)
    const alert = screen.getByRole('alert')
    expect(alert.className).toContain('ntf-stack')
    expect(alert.querySelector('.ntf-toast.is-error')).not.toBeNull()

    rerender(<AuthNotify notifyMessage='Password changed.' notifyState='success' onClose={onClose} />)
    expect(screen.getByRole('status').querySelector('.ntf-toast.is-success')).not.toBeNull()
    fireEvent.click(screen.getByLabelText('Close this message'))
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => { jest.advanceTimersByTime(5000) })
    expect(onClose).toHaveBeenCalledTimes(2)
    jest.useRealTimers()
})

test('nothing is drawn without a message', () => {
    const { container } = render(<AuthNotify message='' type='error' />)
    expect(container.innerHTML).toBe('')
    expect(document.querySelector('.ntf-stack')).toBeNull()
})
