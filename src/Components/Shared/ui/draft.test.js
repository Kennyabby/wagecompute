import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { ApplyFilters, useDraft } from './draft'

// A list whose shown filter changes only on Apply, plus a way to change the
// applied filter from elsewhere, as a figure card does.
const Harness = () => {
    const [applied, setApplied] = useState({ from: '2026-12-01', state: '' })
    const filterDraft = useDraft(applied)
    return (
        <div className='ux'>
            <input aria-label='from' value={filterDraft.draft.from} onChange={(event) => filterDraft.set('from', event.target.value)} />
            <span data-testid='applied'>{`${applied.from}|${applied.state}`}</span>
            <ApplyFilters changed={filterDraft.changed} onApply={() => setApplied(filterDraft.draft)} clearable={!!applied.state} onClear={() => setApplied({ ...applied, state: '' })} />
            <button type='button' onClick={() => setApplied({ ...applied, state: 'waiting' })}>card</button>
        </div>
    )
}

test('filters wait for Apply, and follow changes made elsewhere', () => {
    render(<Harness />)
    const apply = screen.getByRole('button', { name: 'Apply filters' })
    expect(apply).toBeDisabled()

    fireEvent.change(screen.getByLabelText('from'), { target: { value: '2026-09-01' } })
    expect(screen.getByTestId('applied').textContent).toBe('2026-12-01|')
    expect(screen.getByText('Not applied yet')).toBeInTheDocument()
    expect(apply).not.toBeDisabled()

    fireEvent.click(apply)
    expect(screen.getByTestId('applied').textContent).toBe('2026-09-01|')
    expect(screen.queryByText('Not applied yet')).toBeNull()
    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled()

    fireEvent.click(screen.getByText('card'))
    expect(screen.getByTestId('applied').textContent).toBe('2026-09-01|waiting')
    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByTestId('applied').textContent).toBe('2026-09-01|')
})
