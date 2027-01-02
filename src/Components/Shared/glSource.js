// Where each real GL sourceCollection value can be browsed today, see the
// GL-table navigation-tier research this feature was built from. A module
// with no working id-keyed detail view at all (Employees debt-recovery) is
// intentionally left unmapped: landing on that module's page without
// anything to highlight isn't useful, so those show full detail inline in
// the GL row's own details panel instead.
export const GL_SOURCE_ROUTE_MAP = {
    Orders: '/pos',
    Accommodations: '/accommodations',
    Rentals: '/sales',
    // Session-level only (no stable per-row id for one debt/recovery line
    // in the legacy Sales collection today), see Sales.js's deep-link effect.
    Sales: '/sales',
    Expenses: '/expenses',
    FixedAssets: '/assets',
    AssetDepreciations: '/assets',
    AssetDisposals: '/assets',
    AssetCostChanges: '/assets',
    SalesInvoices: '/business-partners',
    CustomerPayments: '/business-partners',
    VendorBills: '/business-partners',
    VendorPayments: '/business-partners',
    InventoryTransactions: '/inventory',
    // Every POSSessions-sourced GL entry is a shortage recovery
    // (deriveInventoryShortageRecoveryEntries). Its count lives in Inventory,
    // Reconciliation, Reports, which moved there from Delivery.
    POSSessions: '/inventory',
    // Vendor payments made against a purchase carry its createdAt.
    Purchase: '/purchase',
    // Folio charges, settlements and corrections; the folio opens on its line.
    FolioLines: '/folios',
    // Refunds on returns and voucher sales; the return or voucher opens.
    Returns: '/returns',
    Vouchers: '/returns',
    // Deposits, refunds and kept fees on hotel reservations; the reservation opens.
    Reservations: '/front-office',
    LandedCosts: '/landed-cost',
    // A delivery run's shortage, charged to the driver.
    DeliveryRuns: '/delivery-runs',
    CostCorrections: '/inventory',
    SitePlant: '/sites',
    GrantReceipts: '/grants',
    Distributions: '/grants',
    Trips: '/fleet',
    FuelLogs: '/fleet',
    WorkOrders: '/manufacturing',
    Cycles: '/farm',
    LivestockEvents: '/farm',
}
// These name one step of a record as id:step, and the page opens the record.
const openById = (row) => ({ open: String(row.sourceId || '').split(':')[0] })
// Pages that take their own link instead of openGlSource.
const GL_SOURCE_LINK = {
    Purchase: (row) => ({ purchase: String(row.sourceId || '') }),
    LandedCosts: (row) => ({ cost: String(row.sourceId || '') }),
    DeliveryRuns: (row) => ({ run: String(row.sourceId || '') }),
    CostCorrections: (row) => ({ run: String(row.sourceId || '') }),
    ...Object.fromEntries(['SitePlant', 'GrantReceipts', 'Distributions', 'Trips', 'FuelLogs', 'WorkOrders', 'Cycles', 'LivestockEvents'].map((name) => [name, openById])),
}

/** What to put in the address so that page opens the record of a ledger entry. */
export const glSourceParams = (row) => (GL_SOURCE_LINK[row.source]
    ? GL_SOURCE_LINK[row.source](row)
    : { openGlSource: `${row.source}:${row.sourceId || ''}`, openGlDate: row.postingDate || '' })
