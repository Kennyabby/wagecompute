import { useContext } from 'react'
import { HiOutlineStatusOffline } from 'react-icons/hi'
import ContextProvider from '../../Resources/ContextProvider'
import { Button } from '../Shared/ui/kit'
import StatusPage from '../Shared/ui/StatusPage'
import '../Shared/ui/kit.css'
import './PauseView.css'

// Pure "waiting on activation check" state. The real activation/subscription
// gate is enforced server-side (every request is checked against the tenant's
// suspension state), this view has no client-side bypass of any kind; it only
// reflects whatever the server has already decided.
//
// While the check is still running the page stays blank: it usually takes a
// moment, and a message that flashes up and vanishes reads as an error.
const PauseView = () => {
    const { viewAccess } = useContext(ContextProvider)

    if (viewAccess === '405') {
        return (
            <StatusPage
                icon={<HiOutlineStatusOffline />}
                tone='bad'
                title='The server did not answer'
                lead='This workspace could not be checked, so it cannot open yet. Check the internet connection, then try again.'
            >
                <div className='st-actions'>
                    <Button variant='primary' className='st-main' onClick={() => window.location.reload()}>Try again</Button>
                </div>
                <p className='st-code'>Error 405, no server response</p>
            </StatusPage>
        )
    }

    return <div className='ux pause-view' aria-busy='true' />
}

export default PauseView
