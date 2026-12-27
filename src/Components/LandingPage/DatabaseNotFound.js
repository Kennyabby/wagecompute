import { useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { HiOutlineDatabase, HiArrowLeft } from 'react-icons/hi';
import ContextProvider from '../../Resources/ContextProvider';
import { Button } from '../Shared/ui/kit';
import StatusPage from '../Shared/ui/StatusPage';

const DatabaseNotFound = ({ isProduction }) => {
  const { storePath } = useContext(ContextProvider)
  const navigate = useNavigate();
  useEffect(() => {
    storePath('database-not-found')
    document.title = "Database Not Found | Enterprise Compute Central"
  }, [storePath])

  // Electron desktop build: the app's own origin (whatever port
  // electron/main.js's spawned wageserver ended up on) is the only place to
  // go back to. The hardcoded localhost:3000 / epxcentral.com addresses are
  // the web deployment's marketing site, unreachable from inside the
  // desktop shell, where navigate('/') lands back on TenantSetup instead.
  const goTo = (path) => {
    if (window.electronAPI?.isElectron) { navigate('/'); return }
    window.open(`${isProduction ? 'https://epxcentral.com' : 'http://localhost:3000'}${path}`, '_self')
  }

  return (
    <StatusPage
      icon={<HiOutlineDatabase />}
      tone='warn'
      title='Workspace not found'
      lead="There is no workspace at this address. Check the spelling of the address, or create a new workspace."
    >
      <div className='st-actions'>
        <Button variant='primary' className='st-main' onClick={() => goTo('/signup')}>Create a workspace</Button>
        <Button variant='quiet' className='st-home' onClick={() => goTo('/')}><HiArrowLeft /> Back to home</Button>
      </div>
      <p className='st-code'>Error 404</p>
    </StatusPage>
  );
};

export default DatabaseNotFound;
