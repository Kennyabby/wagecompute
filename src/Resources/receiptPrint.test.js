import { receiptHtml, RECEIPT_DEFAULTS, logoAddress, keepReceiptLogos } from './receiptPrint'

const slip = { orderNumber: 'ORD-1', items: [{ name: 'Hero', quantity: 1, total: 1500 }], total: 1500 }

describe('receipt logo', () => {
    it('prints the company logo from this server on a local or desktop address', () => {
        const html = receiptHtml(RECEIPT_DEFAULTS.bill, { name: 'Shop', logoUrl: 'http://shop.localhost:3001/public/logo-proxy/abc123' }, slip)
        expect(html).toContain('<img class="logo" src="http://shop.localhost:3001/public/logo-proxy/abc123"')
    })
    it('prints an https logo', () => {
        const html = receiptHtml(RECEIPT_DEFAULTS.payment, { logoUrl: 'https://example.com/public/logo-proxy/abc' }, slip)
        expect(html).toContain('src="https://example.com/public/logo-proxy/abc"')
    })
    it('refuses anything that is not a plain web address', () => {
        for (const logoUrl of [['java', 'script:alert(1)'].join(''), 'data:image/png;base64,AAAA', 'http://x.com/a" onerror="alert(1)', 'http://x.com/a b', '/relative.png']) {
            expect(receiptHtml(RECEIPT_DEFAULTS.bill, { logoUrl }, slip)).not.toContain('<img')
        }
    })
    it('prints no logo when the design says none', () => {
        expect(receiptHtml(RECEIPT_DEFAULTS.kitchen, { logoUrl: 'https://example.com/logo.png' }, slip)).not.toContain('<img')
    })
})

describe('logos kept for printing', () => {
    const custom = { ...RECEIPT_DEFAULTS.payment, logo: 'custom', logoFile: 'abcdefghij12345' }

    it('serves a logo uploaded for one slip through the API, not a Drive link', () => {
        expect(logoAddress(custom, { fileBase: 'https://api.example.com/' })).toBe('https://api.example.com/public/logo-proxy/abcdefghij12345')
        expect(logoAddress(custom, {})).toContain('drive.google.com')
    })

    it('prints the copy fetched ahead of time, so the slip does not wait for it', async () => {
        const company = { logoUrl: 'https://api.example.com/public/logo-proxy/companylogo1' }
        global.fetch = jest.fn(async () => ({ ok: true, blob: async () => new Blob(['png'], { type: 'image/png' }) }))
        await keepReceiptLogos([], company)
        expect(global.fetch).toHaveBeenCalledWith(company.logoUrl, { credentials: 'omit' })
        expect(receiptHtml(RECEIPT_DEFAULTS.payment, company, slip)).toContain('src="data:image/png;base64,')
    })

    it('does not keep a fetched file that is not a web picture', async () => {
        const company = { logoUrl: 'https://api.example.com/public/logo-proxy/svglogo123' }
        global.fetch = jest.fn(async () => ({ ok: true, blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }) }))
        await keepReceiptLogos([], company)
        expect(receiptHtml(RECEIPT_DEFAULTS.payment, company, slip)).toContain(`src="${company.logoUrl}"`)
    })
})
