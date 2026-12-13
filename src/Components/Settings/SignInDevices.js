import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Paged } from '../Shared/ui/kit'

const when = (value) => (value ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '-')
const KIND = { desktop: 'Desktop', mobile: 'Mobile phone', tablet: 'Tablet' }

/**
 * The devices one person has signed in on, newest first, with how many
 * times they signed in on each. The device id is the one the POS uses, so a
 * device named in a sync warning can be found here.
 */
const SignInDevices = ({ userId }) => {
    const { fetchServer, server } = useContext(ContextProvider)
    const [devices, setDevices] = useState(null)

    useEffect(() => {
        if (!userId) return undefined
        let alive = true
        setDevices(null)
        fetchServer('POST', { userId }, 'users/devices', server)
            .then((resp) => { if (alive) setDevices(resp?.ok ? resp.devices || [] : []) })
            .catch(() => { if (alive) setDevices([]) })
        return () => { alive = false }
    }, [userId, fetchServer, server])

    if (!userId) return null
    return (
        <div className='ux-block'>
            <h3 className='ux-section'>Sign-in devices</h3>
            {devices === null && <p className='ux-muted'>Loading...</p>}
            {devices && !devices.length && <p className='ux-muted'>No sign-ins recorded yet. Devices are recorded from the next sign-in on.</p>}
            {devices && devices.length > 0 && (
                <Paged rows={devices} label='sign-in devices' size={10} resetKey={userId}>{(shown) => <table className='ux-table'>
                    <thead>
                        <tr><th>Device</th><th>Kind</th><th className='is-num'>Sign-ins</th><th>Last signed in</th><th>Last seen</th></tr>
                    </thead>
                    <tbody>
                        {shown.map((device) => (
                            <tr key={device._id}>
                                <td><span className='settings-long'>{device.deviceId}</span></td>
                                <td data-label='Kind'>{[KIND[device.kind] || 'Unknown', device.os && device.os !== 'Unknown' ? device.os : '', device.app === 'Desktop app' ? 'desktop app' : device.browser].filter(Boolean).join(', ')}</td>
                                <td data-label='Sign-ins' className='is-num'>{device.loginCount || 0}</td>
                                <td data-label='Last signed in'>{when(device.lastLoginAt)}</td>
                                <td data-label='Last seen'>{when(device.lastSeenAt)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>}</Paged>
            )}
        </div>
    )
}

export default SignInDevices
