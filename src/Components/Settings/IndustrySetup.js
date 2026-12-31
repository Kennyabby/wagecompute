import { useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, SectionHead } from '../Shared/ui/kit'
import { layoutOfCompany, wordFor } from '../Shared/industryLayout'
import { setupOf } from '../Shared/industryWords'
import { MODULE_PAGES } from '../Shared/modulePages'

/** Where the industry's own modules are set up: each keeps its settings on its page. */
const IndustrySetup = ({ name }) => {
    const { centralCompany, enabledModules } = useContext(ContextProvider)
    const navigate = useNavigate()
    const layout = layoutOfCompany(centralCompany)
    return (
        <>
            <SectionHead title={`${name} set-up`} description='What each of your modules needs before staff start using it. Each setting is kept on the page of its module.' />
            <Card flush>
                <ul className='settings-setup'>
                    {setupOf(centralCompany, enabledModules).map(([key, what]) => {
                        const label = wordFor(layout, key, MODULE_PAGES.find((page) => page.key === key)?.label || key)
                        return (
                            <li key={key}>
                                <div><strong>{label}</strong><span className='ux-note'>{what}</span></div>
                                <Button small onClick={() => navigate(`/${key}`)} aria-label={`Open ${label}`}>Open</Button>
                            </li>
                        )
                    })}
                </ul>
            </Card>
        </>
    )
}

export default IndustrySetup
