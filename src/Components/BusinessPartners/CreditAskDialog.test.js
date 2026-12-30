import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import CreditAskDialog from './CreditAskDialog'

const customers = [{ customerId: 'c1', name: 'Acme Stores', customerNo: 'CU001', creditOn: false, creditLimit: 0 }]
const setUp = (final) => {
    const ask = jest.fn().mockResolvedValue({ ok: true, mess: 'Saved.' })
    const onDone = jest.fn()
    render(<CreditAskDialog customers={customers} only='c1' final={final} ask={ask} say={() => {}} onDone={onDone} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Limit (NGN)'), { target: { value: '5000' } })
    return { ask, onDone }
}

test('a final approver sets the limit at once, with no note needed', async () => {
    const { ask, onDone } = setUp(true)
    expect(screen.getByText('Set the credit limit for Acme Stores')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(ask).toHaveBeenCalledWith('customer-credit/request', { reason: '', lines: [{ customerId: 'c1', enabled: true, limit: 5000 }] })
})

test('anyone else sends a request and has to say why', async () => {
    const { ask, onDone } = setUp(false)
    expect(screen.getByText('Ask for a credit limit for Acme Stores')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }))
    expect(await screen.findByText(/Say why the credit is needed/)).toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Why it is needed'), { target: { value: 'Regular buyer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
})
