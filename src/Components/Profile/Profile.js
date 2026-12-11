import './Profile.css'
import { useEffect, useContext } from 'react'
import ContextProvider from '../../Resources/ContextProvider';

const Profile = ()=>{
    const { storePath} = useContext(ContextProvider)
    
    
    useEffect(()=>{
        storePath('profile')
        document.title = 'Profile | Enterprise Compute Central'
    },[storePath])
    
    
    return (
        <>
            PROFILE
        </>
    )
}

export default Profile