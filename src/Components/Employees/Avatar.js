import React, { useEffect, useState } from 'react'
import { initialsOf } from './employeeFields'

/**
 * A person's photo in a small circle. The initials sit underneath, so they are
 * what shows while the photo loads, when it fails and when there is none.
 */
const Avatar = ({ name, photo, large }) => {
    const [state, setState] = useState('loading')
    useEffect(() => { setState('loading') }, [photo])
    return (
        <span className={`emp-avatar${large ? ' is-large' : ''}`} aria-hidden='true'>
            {initialsOf(name)}
            {photo && state !== 'failed' ? (
                <img key={photo} src={photo} alt='' loading='lazy' decoding='async' className={state === 'ready' ? 'is-ready' : ''} onLoad={() => setState('ready')} onError={() => setState('failed')} />
            ) : null}
        </span>
    )
}

export default Avatar
