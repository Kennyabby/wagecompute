import '../Shared/ui/kit.css'
import './LoadingPage.css'
import applogo from '../../Resources/assets/images/enterprisecompute.png'

// Shown while the app works out which workspace this address belongs to.
// Kept plain: the logo, the name and one quiet bar. It is usually on screen
// for a second or two, so nothing here should need reading.
const LoadingPage = () => (
    <div className='ux ld-page' role='status' aria-live='polite'>
        <div className='ld-center'>
            <img src={applogo} className='ld-logo' alt='' />
            <strong>Enterprise Compute</strong>
            <span className='ld-bar' aria-hidden='true'><span /></span>
            <span className='ld-label'>Opening your workspace...</span>
        </div>
    </div>
)

export default LoadingPage
