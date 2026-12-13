import { plainError, plainFailure } from './plainErrors'

test('database and code errors are replaced, a route\'s own wording is kept', () => {
    expect(plainError('getaddrinfo ENOTFOUND cluster0-shard-00-02.example.mongodb.net')).not.toMatch(/mongodb|ENOTFOUND/)
    expect(plainError("Cannot read properties of undefined (reading 'a')")).not.toMatch(/undefined/)
    expect(plainError('Session already closed')).toBe('Session already closed')
    expect(plainFailure({ ok: false, mess: 'E11000 duplicate key error', rows: 2 })).toMatchObject({ ok: false, rows: 2, mess: expect.not.stringMatching(/E11000/) })
})
