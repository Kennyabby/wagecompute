import fetchServer from './fetchServer'

const reply = (status, body) => Promise.resolve({ status, ok: status >= 200 && status < 300, json: () => Promise.resolve(body) })

describe('token refresh', () => {
    afterEach(() => { delete global.fetch })

    test('requests refused together share one refresh and nobody is signed out', async () => {
        let refreshes = 0
        global.fetch = jest.fn((url) => {
            if (url.endsWith('/token')) {
                refreshes += 1
                // A second refresh with the replaced token is what used to fail.
                return refreshes === 1 ? reply(200, { accessToken: 'fresh' }) : reply(403, { message: 'Refresh token revoked or expired' })
            }
            // Refused for this user's access, before and after the refresh.
            return reply(403, { ok: false, err: true, mess: 'Your access to Business Central does not include the Data Sync tab.' })
        })
        window.localStorage.setItem('sessn-id', 'abc')

        const answers = await Promise.all(['bc/sync/history', 'bc/sync/storage', 'bc/changes'].map((endpoint) => fetchServer('GET', {}, endpoint, 'https://api.test')))

        expect(refreshes).toBe(1)
        answers.forEach((answer) => {
            expect(answer.err).toBe(true)
            expect(answer.mess).toMatch(/does not include/)
        })
        expect(window.localStorage.getItem('sessn-id')).toBe('abc')
    })

    // Each starts with a fresh copy, so a refresh kept from the test before is not reused.
    const ask = async (token) => {
        jest.resetModules()
        const ask = require('./fetchServer').default
        global.fetch = jest.fn((url) => (url.endsWith('/token') ? token() : reply(401, { mess: 'Token expired or invalid' })))
        window.localStorage.setItem('sessn-id', 'abc')
        return ask('GET', {}, 'anything', 'https://api.test')
    }

    test('a server that cannot be reached leaves the person still signed in', async () => {
        for (const token of [() => Promise.reject(new TypeError('Failed to fetch')), () => reply(503, { message: 'no database' })]) {
            const answer = await ask(token)
            expect(answer.err).toBe(true)
            expect(answer.mess).toMatch(/still signed in/)
            expect(window.localStorage.getItem('sessn-id')).toBe('abc')
        }
    })

    test('a refused refresh signs the person out', async () => {
        await ask(() => reply(403, { message: 'Refresh token revoked or expired' }))
        expect(window.localStorage.getItem('sessn-id')).toBe(null)
    })
})
