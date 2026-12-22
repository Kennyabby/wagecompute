import { receiptHtml, RECEIPT_DEFAULTS } from './receiptPrint'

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
