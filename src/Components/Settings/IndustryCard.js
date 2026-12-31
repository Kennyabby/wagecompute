import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Check, Notice } from '../Shared/ui/kit'
import IndustrySelect, { industryName } from '../Shared/IndustrySelect'

// Settings, Company Profile: the workspace's industry. The server
// (wageserver SettingsModule/industryRoutes.js) lets only an admin change it,
// checking their record as it is now. Choosing one changes suggestions and
// which Settings sections show. It never turns a module off, changes who can
// do what, or changes the till mode of a workspace already trading.
const IndustryCard = ({ guide }) => {
    const { server, fetchServer, refreshCentralCompany, getSettings, company, companyRecord } = useContext(ContextProvider)
    // The page's copy of the company record is not reloaded while it is
    // open, so the card keeps what it last saved itself.
    const [saved, setSaved] = useState(guide?.industry && guide.industry !== 'general' ? guide.industry : '')
    const [choice, setChoice] = useState(saved)
    const [addCategories, setAddCategories] = useState(true)
    const [state, setState] = useState({ busy: false, error: '', done: '' })
    const profile = (guide?.profiles || []).find((entry) => entry.key === choice)
    const changed = choice !== saved

    const save = async () => {
        setState({ busy: true, error: '', done: '' })
        const resp = await fetchServer('POST', { industry: choice || 'general', addCategories: !!choice && addCategories }, 'company/industry', server)
        if (resp?.err || !resp?.ok) {
            setState({ busy: false, error: resp?.mess || 'The industry could not be saved. Try again.', done: '' })
            return
        }
        const added = Array.isArray(resp.added) ? resp.added : []
        setSaved(choice)
        setState({ busy: false, error: '', done: `Industry set to ${industryName(choice)}.${added.length ? ` Added the product categories ${added.join(', ')}.` : ''}` })
        if (added.length && getSettings) getSettings(company, companyRecord)
        if (refreshCentralCompany) await refreshCentralCompany()
    }

    return (
        <Card
            title='Industry'
            description='What the business does. It decides which modules are suggested, which Settings sections show, the order of the side menu and the dashboard, and where people without their own default module start. Nothing you already have is turned off or removed.'
            footer={<Button variant='primary' onClick={save} disabled={!changed || state.busy}>{state.busy ? 'Saving...' : 'Save industry'}</Button>}
        >
            <div className='settings-industry'>
                <IndustrySelect value={choice} onChange={(value) => { setChoice(value); setState({ busy: false, error: '', done: '' }) }} label='Industry' />
                {profile ? (
                    <dl className='settings-facts'>
                        <div className='settings-fact'><dt>Modules it uses</dt><dd>{profile.suggestedNames.join(', ')}</dd></div>
                        {profile.categories.length ? <div className='settings-fact'><dt>Starter product categories</dt><dd>{profile.categories.join(', ')}</dd></div> : null}
                    </dl>
                ) : <p className='ux-note'>Something else keeps the usual menu and dashboard order and shows every Settings section, as before.</p>}
                {profile && changed ? (
                    <Check
                        label='Add the starter product categories this workspace does not have yet'
                        note='Categories you already have stay as they are. The till mode is not changed.'
                        checked={addCategories}
                        onChange={(event) => setAddCategories(event.target.checked)}
                    />
                ) : null}
                {state.error ? <Notice tone='bad' title='Not saved'>{state.error}</Notice> : null}
                {state.done ? <Notice tone='good' title='Saved'>{state.done}</Notice> : null}
            </div>
        </Card>
    )
}

export default IndustryCard
