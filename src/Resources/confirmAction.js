import { useEffect, useState } from 'react'
import { Button, Dialog } from '../Components/Shared/ui/kit'
import './Notify/Notify.css'

/**
 * The app's own "are you sure?", in place of window.confirm, which cannot be
 * styled, shows the site's address as its title, and on some phones and in
 * the desktop build does not appear at all.
 *
 *   if (!(await confirmAction('Delete the plan "basic"?'))) return
 *
 * The question may be a string, or { message, title, confirm, danger }. With
 * no host on the page (a test, or a screen outside App), it falls back to
 * window.confirm so the question is still asked.
 */
let show = null

// The button says what will happen. Questions start with their verb, so it is
// read from there when the caller does not name it.
const VERBS = {
    delete: ['Delete', true], remove: ['Remove', true], terminate: ['Terminate', true], clear: ['Clear', true],
    cancel: ['Yes, cancel it', true], turn: ['Turn it off', true], reset: ['Reset', true], lift: ['Lift the ban', false],
    put: ['Put it back', true], read: ['Read it again', false], start: ['Start', false], end: ['End it', true],
}
const asked = (question) => {
    const given = typeof question === 'string' ? { message: question } : { ...(question || {}) }
    const message = String(given.message || '')
    const first = message.replace(/^(are you sure you want to|automatically|permanently)\s+/i, '').match(/^[A-Za-z]+/)?.[0]?.toLowerCase()
    const [word, harmful] = /anyway\?/i.test(message) ? ['Continue anyway', true] : VERBS[first] || ['Continue', false]
    return { title: given.title || 'Are you sure?', message, confirm: given.confirm || word, danger: given.danger ?? harmful }
}

export const confirmAction = (question) => new Promise((resolve) => {
    const shown = asked(question)
    if (!show) { resolve(window.confirm(shown.message)); return }
    show({ ...shown, resolve })
})

/** Rendered once at the root of each app. */
export const ConfirmHost = () => {
    const [question, setQuestion] = useState(null)
    useEffect(() => {
        // A second question waits for the first one's answer.
        const queue = []
        const next = () => setQuestion(queue[0] || null)
        show = (item) => {
            queue.push({ ...item, resolve: (answer) => { item.resolve(answer); queue.shift(); next() } })
            if (queue.length === 1) next()
        }
        return () => { show = null; queue.splice(0).forEach((item) => item.resolve(false)) }
    }, [])
    if (!question) return null
    return (
        <Dialog
            title={question.title}
            onClose={() => question.resolve(false)}
            onSubmit={() => question.resolve(true)}
            footer={(
                <div className='ntf-foot'>
                    <Button onClick={() => question.resolve(false)}>Go back</Button>
                    <Button variant={question.danger ? 'danger' : 'primary'} type='submit'>{question.confirm}</Button>
                </div>
            )}
        >
            {question.message.split(/\n{2,}/).map((part, index) => <p key={index} className='ntf-question'>{part}</p>)}
        </Dialog>
    )
}
