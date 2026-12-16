// First orders and empty filters, kept apart so the tabs and the page agree.
export const FIRST = {
    products: { key: 'id', down: true },
    transfers: { key: 'transferNo', down: true },
    stock: { key: 'name', down: false },
}
export const NO_PRODUCT_FILTERS = { category: '', type: '', low: '', place: '', noBarcode: '' }
