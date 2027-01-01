// What each module needs set up before it opens, and whether it has been.
// Used by the page shell (Dashboard.js), which holds a module back until it is
// ready, and by the notifications, which tell an admin what is left.

const CORE_LEDGER_PAGES = new Set(['settings', 'journals', 'reports', 'employees', 'departments', 'positions'])

const SETTING_REQUIREMENTS = {
    dashboard: [
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['warehouses', 'warehouses', 'Warehouses'],
        ['product_categories', 'categories', 'Product and posting categories'],
    ],
    attendance: [
        ['import_columns', 'import_columns', 'Attendance import columns'],
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
    payroll: [
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
    inventory: [
        ['uom', 'mearsures', 'Product units of measure'],
        ['warehouses', 'warehouses', 'Warehouses and locations'],
        ['product_categories', 'categories', 'Product categories'],
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
    assets: [
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
    ],
    pos: [
        ['uom', 'mearsures', 'Product units of measure'],
        ['warehouses', 'warehouses', 'Sales warehouses'],
        ['product_categories', 'categories', 'Product categories'],
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['posSettings', 'posSettings', 'POS tables/sessions'],
    ],
    delivery: [
        ['uom', 'mearsures', 'Product units of measure'],
        ['warehouses', 'warehouses', 'Delivery warehouses'],
        ['product_categories', 'categories', 'Product categories'],
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['posSettings', 'posSettings', 'Delivery/POS service points'],
    ],
    sales: [
        ['uom', 'mearsures', 'Product units of measure'],
        ['warehouses', 'warehouses', 'Sales warehouses'],
        ['product_categories', 'categories', 'Sales points and item categories'],
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
    'business-partners': [
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
    ],
    accommodations: [
        ['product_categories', 'categories', 'Accommodation room categories'],
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
    purchase: [
        ['uom', 'mearsures', 'Product units of measure'],
        ['warehouses', 'warehouses', 'Receiving warehouses'],
        ['product_categories', 'categories', 'Purchase categories'],
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
    expenses: [
        ['product_categories', 'categories', 'Expense categories'],
        ['paymentMethods', 'paymentMethods', 'Payment methods'],
        ['approvalConfig', 'modules', 'Approval configuration'],
    ],
}

const LEDGER_REQUIREMENTS = {
    dashboard: {
        title: 'Platform dashboard',
        fields: [
            ['orders', 'revenueAccount', 'Orders revenue'],
            ['orders', 'receivableAccount', 'Orders receivable'],
            ['inventory', 'inventoryAccount', 'Inventory asset'],
            ['inventory', 'costOfSalesAccount', 'Cost of sales'],
            ['inventory', 'workInProgressAccount', 'Production WIP'],
            ['inventory', 'productionVarianceAccount', 'Production variance'],
            ['purchase', 'directExpenseAccount', 'Purchase account'],
            ['purchase', 'payableAccount', 'Purchase payable'],
            ['vendors', 'payableAccount', 'Vendor payable'],
            ['vendors', 'expenseAccount', 'Vendor bill expense'],
            ['corporateSales', 'revenueAccount', 'Corporate sales revenue'],
            ['corporateSales', 'receivableAccount', 'Corporate customer receivable'],
            ['expenses', 'payableAccount', 'Expense payable'],
            ['accommodations', 'revenueAccount', 'Accommodation revenue'],
            ['accommodations', 'receivableAccount', 'Accommodation receivable'],
            ['rentals', 'revenueAccount', 'Rental revenue'],
            ['rentals', 'receivableAccount', 'Rental receivable'],
            ['sales', 'productRevenueAccount', 'Sales product revenue'],
            ['sales', 'employeeReceivableAccount', 'Employee receivable'],
            ['payroll', 'salaryExpenseAccount', 'Salary expense'],
            ['payroll', 'salaryPayableAccount', 'Salary payable'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
        ],
    },
    attendance: {
        title: 'Attendance',
        fields: [
            ['payroll', 'salaryExpenseAccount', 'Salary expense'],
            ['payroll', 'salaryPayableAccount', 'Salary payable'],
            ['payroll', 'employeeReceivableAccount', 'Employee receivable'],
        ],
    },
    payroll: {
        title: 'Payroll',
        fields: [
            ['payroll', 'salaryExpenseAccount', 'Salary expense'],
            ['payroll', 'salaryPayableAccount', 'Salary payable'],
            ['payroll', 'employeeReceivableAccount', 'Employee receivable'],
        ],
    },
    inventory: {
        title: 'Inventory',
        fields: [
            ['inventory', 'inventoryAccount', 'Inventory asset'],
            ['inventory', 'payableAccount', 'Inventory payable'],
            ['inventory', 'costOfSalesAccount', 'Cost of sales'],
            ['inventory', 'adjustmentAccount', 'Inventory adjustment'],
            ['inventory', 'workInProgressAccount', 'Production WIP'],
            ['inventory', 'productionVarianceAccount', 'Production variance'],
        ],
    },
    assets: {
        title: 'Assets',
        fields: [
            ['assets', 'fixedAssetAccount', 'Fixed asset account'],
            ['assets', 'accumulatedDepreciationAccount', 'Accumulated depreciation account'],
            ['assets', 'depreciationExpenseAccount', 'Depreciation expense account'],
            ['assets', 'payableAccount', 'Asset payable account'],
            ['assets', 'disposalGainAccount', 'Asset disposal gain account'],
            ['assets', 'disposalLossAccount', 'Asset disposal loss account'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
        ],
    },
    pos: {
        title: 'Point of Sales',
        fields: [
            ['orders', 'revenueAccount', 'Order revenue'],
            ['orders', 'receivableAccount', 'Order receivable'],
            ['inventory', 'inventoryAccount', 'Inventory asset'],
            ['inventory', 'costOfSalesAccount', 'Cost of sales'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
        ],
    },
    delivery: {
        title: 'Order delivery',
        fields: [
            ['orders', 'revenueAccount', 'Order revenue'],
            ['orders', 'receivableAccount', 'Order receivable'],
            ['inventory', 'inventoryAccount', 'Inventory asset'],
            ['inventory', 'costOfSalesAccount', 'Cost of sales'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
        ],
    },
    sales: {
        title: 'Sales',
        fields: [
            ['sales', 'productRevenueAccount', 'Product revenue'],
            ['sales', 'serviceRevenueAccount', 'Service revenue'],
            ['sales', 'employeeReceivableAccount', 'Employee receivable'],
            ['sales', 'salaryPayableAccount', 'Salary payable'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
            ['sales', 'salesPointMappings', 'revenueAccount', 'Sales point'],
        ],
    },
    accommodations: {
        title: 'Accommodation',
        fields: [
            ['accommodations', 'revenueAccount', 'Accommodation revenue'],
            ['accommodations', 'receivableAccount', 'Accommodation receivable'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
            ['accommodations', 'roomMappings', 'revenueAccount', 'Room'],
        ],
    },
    purchase: {
        title: 'Purchases',
        fields: [
            ['purchase', 'directExpenseAccount', 'Default purchase account'],
            ['purchase', 'payableAccount', 'Purchase payable'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
            ['purchase', 'categoryMappings', 'accountCode', 'Purchase category'],
        ],
    },
    'business-partners': {
        title: 'Corporate customers and vendors',
        fields: [
            ['corporateSales', 'revenueAccount', 'Corporate sales revenue'],
            ['corporateSales', 'receivableAccount', 'Corporate customer receivable'],
            ['vendors', 'payableAccount', 'Vendor payable'],
            ['vendors', 'expenseAccount', 'Vendor bill expense'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
        ],
    },
    expenses: {
        title: 'Expenses',
        fields: [
            ['expenses', 'payableAccount', 'Expense payable'],
        ],
        lists: [
            ['paymentMethods', null, 'accountCode', 'Payment method'],
            ['expenses', 'categoryMappings', 'accountCode', 'Expense category'],
        ],
    },
}

const getPostingAccountCodes = (chartOfAccounts = []) => {
    const codes = new Set()
    ;(chartOfAccounts || []).forEach((section) => {
        ;(section?.accounts || []).forEach((account) => {
            const headerType = String(account?.['header-type'] || '').toLowerCase()
            const code = account?.['g/l code']
            if (!['header', 'sub-header'].includes(headerType) && code !== undefined && code !== null && code !== '') {
                codes.add(String(Number(code)))
            }
        })
    })
    return codes
}

const getSettingsSetupIssues = (page, settings = []) => {
    const requirements = SETTING_REQUIREMENTS[page] || []
    if (!requirements.length) return []

    return requirements.reduce((missing, [settingName, fieldName, label]) => {
        const setting = (settings || []).find((item) => item?.name === settingName)
        const value = setting?.[fieldName]
        const hasValue = Array.isArray(value)
            ? value.length > 0
            : value && typeof value === 'object'
                ? Object.keys(value).length > 0
                : Boolean(value)

        if (!setting?.name || !hasValue) {
            missing.push(`${label} must be configured in Settings before this module can be used.`)
        }
        return missing
    }, [])
}

// An empty list of links means the things being linked do not exist yet, or
// were added after the links were last saved: links are made only when
// Accounting Links is saved. "Not available yet" left people with nowhere to
// go, so each list says where its rows come from and how to bring them in.
const LINKS_STEP = 'then open Settings, Accounting Links, press Refresh Links and Save Links'
export const EMPTY_LIST_STEPS = {
    'Payment method': `No payment methods yet. Add them in Settings, Payment Methods, ${LINKS_STEP}.`,
    'Sales point': `No sales points yet. Add a selling location in Settings, Warehouses, ${LINKS_STEP}.`,
    Room: `No rooms yet. Add each room in Inventory as a product in the category "room" (create that category first in Settings, Product Categories if it is missing), ${LINKS_STEP}. Each room then gets its own revenue account.`,
    'Purchase category': `No purchase categories yet. Add them in Settings, Product Categories, ${LINKS_STEP}.`,
    'Expense category': `No expense accounts yet. Add accounts under Expenses in Journals & COA, Chart of accounts, ${LINKS_STEP}.`,
}
const emptyListStep = (label) => EMPTY_LIST_STEPS[label] || `No ${label.toLowerCase()} links yet. Open Settings, Accounting Links, press Refresh Links and Save Links.`

export const getLedgerSetupStatus = (page, settings = [], chartOfAccounts = [], options = {}) => {
    if (CORE_LEDGER_PAGES.has(page)) return { ready: true, checking: false, missing: [], settingMissing: [], ledgerMissing: [], title: '' }

    const requirement = LEDGER_REQUIREMENTS[page]
    if (!requirement) return { ready: true, checking: false, missing: [], settingMissing: [], ledgerMissing: [], title: '' }

    const settingsLoaded = options.settingsLoaded !== false
    const chartLoaded = options.chartLoaded !== false
    if (!settingsLoaded || !chartLoaded) {
        return {
            ready: false,
            checking: true,
            missing: [],
            settingMissing: [],
            ledgerMissing: [],
            title: requirement.title,
        }
    }

    const ledgerMissing = []
    // The same gaps for the free setup helper, which must never be sent a
    // record's name: a payment method or room is counted, not named.
    const helperGaps = []
    const postingCodes = getPostingAccountCodes(chartOfAccounts)
    const mappings = (settings || []).find((setting) => setting?.name === 'accountingMappings')
    const modules = mappings?.modules || {}

    const hasValidCode = (code) => {
        if (code === undefined || code === null || code === '') return false
        return postingCodes.has(String(Number(code)))
    }

    if (!postingCodes.size) {
        ledgerMissing.push('Initialize the Chart of Accounts so posting accounts are available.')
        helperGaps.push('The chart of accounts has no posting accounts yet.')
    }

    if (!mappings?.name) {
        ledgerMissing.push('Create the Operational G/L Linking record from Settings or Journals.')
        helperGaps.push('The account links have never been saved.')
    }

    // Links for a part this industry never uses, such as rentals in a shop, are not asked for.
    const asked = (requirement.fields || []).filter(([moduleName]) => !options.fit || options.fit.part(`link:${moduleName}`))
    asked.forEach(([moduleName, field, label]) => {
        if (!hasValidCode(modules?.[moduleName]?.[field])) {
            ledgerMissing.push(`${label} is not linked to a valid posting account.`)
            helperGaps.push(`Account link missing: ${label}.`)
        }
    })

    ;(requirement.lists || []).forEach(([moduleName, listName, field, label]) => {
        const rows = listName ? modules?.[moduleName]?.[listName] : modules?.[moduleName]
        if (!Array.isArray(rows) || !rows.length) {
            // The step names no record, so the free setup helper may have it too.
            ledgerMissing.push(emptyListStep(label))
            helperGaps.push(emptyListStep(label))
            return
        }

        let unlinked = 0
        rows.forEach((row) => {
            if (!hasValidCode(row?.[field])) {
                unlinked += 1
                ledgerMissing.push(`${label} "${row?.label || row?.key || 'Unnamed'}" is not linked to a valid posting account.`)
            }
        })
        if (unlinked) helperGaps.push(`${unlinked} of ${rows.length} ${label.toLowerCase()} links have no posting account.`)
    })

    const settingMissing = getSettingsSetupIssues(page, settings)
    const missing = Array.from(new Set([...settingMissing, ...ledgerMissing]))
    // Setting labels are the product's own words, so they are safe as they are.
    const helperMissing = Array.from(new Set([...settingMissing, ...helperGaps]))

    return {
        ready: missing.length === 0,
        checking: false,
        missing,
        settingMissing: Array.from(new Set(settingMissing)),
        ledgerMissing: Array.from(new Set(ledgerMissing)),
        helperMissing,
        title: requirement.title,
    }
}
