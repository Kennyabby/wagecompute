import { render, screen, fireEvent } from '@testing-library/react'
import { BlindCountFields, BlindReview, countsLocked, lastCounts, takeCount, withLatestCount } from './SessionCount'

const points = ['cash', 'moniepoint']
const who = { by: 'till@shop.test', at: 1 }
const look = (session, counted) => {
    const { counts, closingCount } = takeCount(session, counted, points, who)
    return { counts, session: closingCount ? { ...session, closingCount } : session, saved: !!closingCount }
}

test('the first count and one correction are allowed, then the counts lock', () => {
    const first = look({ start: 5 }, { cash: '100' })
    expect(first.saved).toBe(true)
    expect(first.counts).toEqual({ cash: 100, moniepoint: 0 })
    expect(countsLocked(first.session)).toBe(false)
    const second = look(first.session, { cash: '100', moniepoint: '50' })
    expect(countsLocked(second.session)).toBe(true)
    // A third set is ignored: the debt comes from the locked counts.
    const third = look(second.session, { cash: '900', moniepoint: '50' })
    expect(third.saved).toBe(false)
    expect(third.counts).toEqual({ cash: 100, moniepoint: 50 })
    expect(lastCounts(third.session)).toEqual({ cash: 100, moniepoint: 50 })
})

test('looking again at the same counts does not use the correction', () => {
    const first = look({ start: 5 }, { cash: '100' })
    const again = look(first.session, { cash: '100.0', moniepoint: '' })
    expect(again.saved).toBe(false)
    expect(countsLocked(again.session)).toBe(false)
})

test('a lock made on another device is picked up', () => {
    const locked = look(look({ start: 5 }, { cash: 1 }).session, { cash: 2 }).session
    expect(countsLocked(withLatestCount({ start: 5 }, locked))).toBe(true)
    expect(withLatestCount(locked, undefined)).toBe(locked)
})

test('the form has one box per pay point and nothing filled in', () => {
    const onChange = jest.fn()
    render(<BlindCountFields payPoints={points} counted={{}} onChange={onChange} />)
    const boxes = screen.getAllByRole('spinbutton')
    expect(boxes.map((box) => [box.name, box.value])).toEqual([['moniepoint', ''], ['cash', '']])
    fireEvent.change(boxes[0], { target: { value: '7' } })
    expect(onChange).toHaveBeenCalledTimes(1)
})

test('locked counts cannot be typed over', () => {
    render(<BlindCountFields payPoints={points} counted={{ cash: 4 }} onChange={() => {}} locked />)
    screen.getAllByRole('spinbutton').forEach((box) => expect(box).toBeDisabled())
})

test('the confirmation shows the total debt only, and no way back once locked', () => {
    const { rerender, container } = render(<BlindReview debt={2500} onBack={() => {}} onEnd={() => {}} />)
    expect(container.textContent).toContain('₦2,500')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('Back to edit')).toBeInTheDocument()
    rerender(<BlindReview debt={2500} locked onBack={() => {}} onEnd={() => {}} />)
    expect(screen.queryByText('Back to edit')).toBeNull()
})
