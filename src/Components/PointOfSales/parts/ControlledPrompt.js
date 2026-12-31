import { useState } from 'react'
import { Button, Dialog, Field } from '../../Shared/ui/kit'

/** Asks for the prescription before a controlled product goes on an order. */
const ControlledPrompt = ({ product, registerClass, onCancel, onAdd }) => {
    const [reference, setReference] = useState('')
    const [prescriber, setPrescriber] = useState('')
    const ready = reference.trim() && prescriber.trim()
    return (
        <Dialog
            title={`${product.name} (${product.i_d}) is controlled`}
            onClose={onCancel}
            onSubmit={() => { if (ready) onAdd({ reference: reference.trim(), prescriber: prescriber.trim() }) }}
            footer={(
                <>
                    <Button onClick={onCancel}>Cancel</Button>
                    <Button type='submit' variant='primary' disabled={!ready}>Add to the order</Button>
                </>
            )}
        >
            <p className='ux-note'>{`${registerClass ? `${registerClass}. ` : ''}The prescription goes on the controlled register with this sale.`}</p>
            <Field label='Prescription number'><input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} required autoFocus /></Field>
            <Field label='Prescriber'><input value={prescriber} maxLength={120} onChange={(e) => setPrescriber(e.target.value)} required /></Field>
        </Dialog>
    )
}

export default ControlledPrompt
