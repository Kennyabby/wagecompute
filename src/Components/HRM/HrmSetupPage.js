import { useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { PASSWORD_HINT, passwordProblem } from '../../Resources/passwordRule'
import { Button, Card, Field, Loading, Notice } from '../Shared/ui/kit'
import './HRM.css'

/**
 * Where the emailed HRM sign-in link lands (wageserver hrmSetup.js). The
 * link works once: the employee chooses a password and then signs in with
 * their staff number. Nothing here needs a sign-in.
 */
const HrmSetupPage = () => {
    const { server } = useContext(ContextProvider)
    const navigate = useNavigate()
    // Read once: the address is cleared below, and later renders would find nothing.
    const [{ u, t }] = useState(() => {
        const params = new URLSearchParams(window.location.search)
        return { u: params.get('u') || '', t: params.get('t') || '' }
    })
    const [link, setLink] = useState(null) // { name, login, workspace } once checked
    const [failed, setFailed] = useState('')
    const [password, setPassword] = useState('')
    const [again, setAgain] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [done, setDone] = useState('')

    const post = async (path, body) => {
        try {
            const response = await fetch(`${server}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            const data = await response.json().catch(() => ({}))
            return response.ok ? data : { err: true, mess: data.mess }
        } catch (error) {
            return { err: true, mess: 'The server could not be reached. Check the connection and try again.' }
        }
    }

    useEffect(() => {
        document.title = 'Choose your password | Enterprise Compute Central'
        // The token is kept out of the address bar from here on, so it is not
        // left in the browser's history or shown over a shoulder.
        window.history.replaceState(null, '', window.location.pathname)
        if (!u || !t) { setFailed('This link is not complete. Open it again from the email.'); return }
        post('/hrm-setup/check', { u, t }).then((resp) => (resp.err ? setFailed(resp.mess || 'This link has expired or was already used. Ask HR to send you a new one.') : setLink(resp)))
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const finish = async () => {
        if (busy) return
        const issue = passwordProblem(password, { email: link.login, name: link.name, company: link.workspace })
        if (issue) { setProblem(issue); return }
        if (password !== again) { setProblem('The two passwords are not the same. Type them again.'); return }
        setBusy(true)
        setProblem('')
        const resp = await post('/hrm-setup/finish', { u, t, password })
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The password could not be saved. Please try again.'); return }
        setDone(resp.login)
    }

    return (
        <main className='ux hrm-setup'>
            <Card title={done ? 'Your password is set' : 'Choose your password'} description={link ? `${link.workspace}` : undefined}>
                {failed ? <Notice tone='warn' title='This link cannot be used'>{failed}</Notice>
                    : !link ? <Loading label='Checking the link' rows={3} />
                        : done ? (
                            <>
                                <p>Sign in with your staff number, <strong>{done}</strong>, and the password you just chose.</p>
                                <Button variant='primary' onClick={() => navigate('/login')}>Go to sign in</Button>
                            </>
                        ) : (
                            <form onSubmit={(event) => { event.preventDefault(); finish() }}>
                                <p>Hi {link.name}. Your sign-in ID is your staff number, <strong>{link.login}</strong>.</p>
                                {problem ? <Notice tone='warn'><span role='status'>{problem}</span></Notice> : null}
                                <fieldset className='ux-form' disabled={busy}>
                                    <Field label='New password' hint={PASSWORD_HINT}><input type='password' autoComplete='new-password' value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
                                    <Field label='The same password again'><input type='password' autoComplete='new-password' value={again} onChange={(event) => setAgain(event.target.value)} /></Field>
                                </fieldset>
                                <Button variant='primary' type='submit' disabled={busy || !password || !again}>{busy ? 'Saving...' : 'Save my password'}</Button>
                            </form>
                        )}
            </Card>
        </main>
    )
}

export default HrmSetupPage
