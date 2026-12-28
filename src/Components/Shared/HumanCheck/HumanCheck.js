// Cloudflare Turnstile, the human check on sign-in pages and public forms.
// The server checks the token again (wageserver SystemModule/turnstile.js);
// this side only collects it.
//
// const human = useHumanCheck('sign-in')
//   <HumanCheck check={human} />            where the widget sits
//   disabled={!human.ready}                 on the submit button
//   body: human.withToken({ ... })          adds turnstileToken
//   human.reset()                           after every attempt: a token works once
//
// Off when REACT_APP_TURNSTILE_SITE_KEY is not set, and in the desktop build,
// which has no public pages. Locally, use Cloudflare's test site key
// 1x00000000000000000000AA: the real key only loads on the live hostnames.
import { useCallback, useEffect, useRef, useState } from 'react'
import './HumanCheck.css'

const SITE_KEY = String(process.env.REACT_APP_TURNSTILE_SITE_KEY || '').trim()
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const isDesktop = () => !!window.electronAPI?.isElectron

let loading = null
const loadScript = () => {
    if (window.turnstile) return Promise.resolve(window.turnstile)
    if (!loading) {
        loading = new Promise((resolve, reject) => {
            const tag = document.createElement('script')
            tag.src = SCRIPT
            tag.async = true
            tag.defer = true
            tag.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('missing')))
            tag.onerror = () => { loading = null; tag.remove(); reject(new Error('blocked')) }
            document.head.appendChild(tag)
        })
    }
    return loading
}

export const useHumanCheck = (action) => {
    const needed = !!SITE_KEY && !isDesktop()
    const [token, setToken] = useState('')
    const [problem, setProblem] = useState('')
    // A callback ref, so the widget is drawn whenever its box appears, also
    // when a form shows it only on a later step.
    const [box, setBox] = useState(null)
    const widget = useRef(null)

    useEffect(() => {
        if (!needed || !box) return undefined
        let gone = false
        loadScript().then((turnstile) => {
            if (gone || widget.current !== null) return
            widget.current = turnstile.render(box, {
                sitekey: SITE_KEY,
                action: String(action || 'form').replace(/[^a-z0-9_-]/gi, '-').slice(0, 32),
                theme: 'light',
                size: 'flexible',
                callback: (value) => { setToken(value); setProblem('') },
                'expired-callback': () => setToken(''),
                'timeout-callback': () => setToken(''),
                'error-callback': () => {
                    setToken('')
                    setProblem('The human check could not finish. Press Try again, or refresh the page.')
                    // Returning true tells Turnstile the error is handled here.
                    return true
                },
            })
        }).catch(() => {
            if (!gone) setProblem('The human check could not load. Check your connection, or turn off anything that blocks scripts, then refresh the page.')
        })
        return () => {
            gone = true
            if (widget.current !== null && window.turnstile) {
                try { window.turnstile.remove(widget.current) } catch (error) { /* already gone */ }
            }
            widget.current = null
            setToken('')
        }
    }, [needed, action, box])

    const reset = useCallback(() => {
        if (!needed) return
        setToken('')
        setProblem('')
        if (widget.current !== null && window.turnstile) {
            try { window.turnstile.reset(widget.current) } catch (error) { /* reloads on next render */ }
        }
    }, [needed])

    const withToken = useCallback((body) => (needed ? { ...body, turnstileToken: token } : body), [needed, token])

    return { needed, ready: !needed || !!token, token, problem, box: setBox, reset, withToken }
}

/** Where the widget sits in the form. Renders nothing when the check is off. */
export const HumanCheck = ({ check, className = '' }) => {
    if (!check?.needed) return null
    return (
        <div className={`human-check ${className}`.trim()}>
            <div ref={check.box} className='human-check-box' />
            {check.problem ? (
                <p className='human-check-problem' role='alert'>
                    {check.problem} <button type='button' onClick={check.reset}>Try again</button>
                </p>
            ) : null}
        </div>
    )
}

export default HumanCheck
