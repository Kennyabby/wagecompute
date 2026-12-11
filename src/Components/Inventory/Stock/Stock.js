import React, { useState, useEffect, useRef, useContext, useMemo } from 'react';
import { generatePDF, generateExcel } from '../../../utils/exportUtils';
import 'react-datepicker/dist/react-datepicker.css';
import ContextProvider from '../../../Resources/ContextProvider';
import { currentDayWindow } from '../../../Resources/viewWindow'
import { syncPendingChanges } from '../../../Resources/offlineSync';
import './Stock.css';

const Stock = ({
    isNewEntry,
    setIsNewView,
    setIsOnView,
    clickedLabel,
    isSaveClicked,
    setIsSaveValue,
    isTransferClicked,
    setIsTransferValue,
    postingDate,
    searchQuery
}) => {

    const {
        server, fetchServer, getProductsStockReport,
        setAlert, setAlertState, setAlertTimeout, intervalPeriod,
        products, settings, company, companyRecord, centralCompany,
          runApprovalWorkFlow, approvals, isOwnApproval, getApprovals, allowBacklogs,
        inventoryDateRange, setInventoryDateRange, getSessionStart
    } = useContext(ContextProvider);
    const intervalRef = useRef(null);
    const [warehouses, setWarehouses] = useState([]);
    const [categories, setCategories] = useState([]);

    // `dateRange` is the live draft bound to the date inputs, seeded from the
    // shared `inventoryDateRange` (App.js) each time this page mounts.
    // Changing it no longer fetches anything by itself. The shared range
    // itself is what's actually been fetched; it only changes when Apply
    // Filters is clicked here (or on Stock/Adjustments/Overview, all three
    // pages read and write the same value), and is what the periodic
    // background refresh interval re-fetches on. Since only one of these
    // Inventory tabs is ever mounted at a time, applying a new range on one
    // and switching to another picks it up automatically via this same
    // useState initializer, keeping every page's date picker honest about
    // what period its numbers actually cover. Warehouse/Category/Search stay
    // pure client-side filters over whatever's already loaded, no server
    // round-trip needed for those.
    const [dateRange, setDateRange] = useState(inventoryDateRange);
    // 'idle' | 'loading' | 'success' | 'error', drives the status section
    // next to the Apply Filters button; 'loading' also gates the button
    // against duplicate clicks so a slow request can't be fired twice.
    const [applyStatus, setApplyStatus] = useState('idle');
    const [applyMessage, setApplyMessage] = useState('');
    const applyStatusTimeoutRef = useRef(null);

    // Without admin status or allowBacklogs, only the current day is shown.
    const isNonAdmin = companyRecord?.status !== 'admin' && !allowBacklogs;
    // The current day only (Resources/viewWindow.js).
    const getNonAdminDateBounds = () => currentDayWindow(getSessionStart);

    // Fetch warehouses from the database
    const getWarehouses = async () => {
        try {
            const response = await fetchServer(
                'POST',
                {
                    database: company,
                    collection: 'Warehouses',
                    prop: {}
                },
                'getDocsDetails',
                server
            );
            if (response.record) {
                setWarehouses(response.record);
            }
        } catch (error) {
            console.error('Error fetching warehouses:', error);
            setAlertState('error');
            setAlert('Failed to load warehouses');
            setAlertTimeout(2000);
        }
    };

    // Fetch categories from the database
    const getCategories = async () => {
        try {
            const response = await fetchServer(
                'POST',
                {
                    database: company,
                    collection: 'ItemGroups',
                    prop: {}
                },
                'getDocsDetails',
                server
            );
            if (response.record) {
                const formattedCategories = response.record.map(cat => ({
                    code: cat.code || cat.name,
                    name: cat.name
                }));
                setCategories(formattedCategories);
            }
        } catch (error) {
            console.error('Error fetching categories:', error);
            setAlertState('error');
            setAlert('Failed to load categories');
            setAlertTimeout(2000);
        }
    };
    const [wrhs, setWrhs] = useState([]);
    const [fromWarehouse, setFromWarehouse] = useState('');
    const [toWarehouse, setToWarehouse] = useState('');
    const [curWarehouse, setCurWarehouse] = useState('all');
    const [curCategory, setCurCategory] = useState('all');
    const [searchTerm, setSearchTerm] = useState('');
    const [transferEntries, setTransferEntries] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [showColumnManager, setShowColumnManager] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);
    const transferApproval = useMemo(() => {
        return (approvals || []).find((approval) => (
            approval.module === 'inventory' &&
            approval.section === 'posttransfer' &&
            approval.handlerId === companyRecord?.emailid &&
            !approval.message
        )) || null;
    }, [approvals, companyRecord?.emailid]);
    const canPostTransferDirectly = companyRecord?.status === 'admin'
        || companyRecord?.permissions?.includes('all')
        || companyRecord?.permissions?.includes('approve_posttransfer')                        
    const refreshStockData = async () => {
        const cmp_val = window.localStorage.getItem('sessn-cmp')
        try {
            await Promise.all([
                getWarehouses(),
                getCategories(),
                getProductsStockReport(cmp_val, products, { startDate: inventoryDateRange.startDate, endDate: inventoryDateRange.endDate })
            ]);
        } catch (e) { }
    }
    const [availableColumns, setAvailableColumns] = useState([
        // Basic Info (always visible)
        { id: 'i_d', name: 'Product ID', category: 'basic', visible: true, required: true },
        { id: 'name', name: 'Product Name', category: 'basic', visible: true, required: true },
        { id: 'salesUom', name: 'UOM', category: 'basic', visible: true, required: true },

        // Opening Stock
        { id: 'openingQuantity', name: 'Opening Stock', category: 'stock', visible: true, required: true },
        { id: 'openingCost', name: 'Opening Value', category: 'stock', visible: true, required: true },

        // Purchases
        { id: 'purchasedQty', name: 'Purchased Qty', category: 'purchases', visible: true, required: true },
        { id: 'purchaseCost', name: 'Purchase Cost', category: 'purchases', visible: true, required: false },

        // Transfers
        { id: 'transferInQty', name: 'Transfer In', category: 'transfers', visible: true, required: false },
        { id: 'transferOutQty', name: 'Transfer Out', category: 'transfers', visible: true, required: false },

        // Sales
        { id: 'soldQty', name: 'Sold Qty', category: 'sales', visible: true, required: true },
        { id: 'salesValue', name: 'Sales Value', category: 'sales', visible: true, required: false },
        { id: 'costOfGoodsSold', name: 'COGS', category: 'sales', visible: true, required: false },

        // Adjustments
        { id: 'netAdjustmentQty', name: 'Net Adjustment Qty', category: 'adjustments', visible: false, required: false },
        { id: 'netAdjustmentCost', name: 'Net Adjustment Cost', category: 'adjustments', visible: false, required: false },
        { id: 'positiveAdjustmentQty', name: 'Positive Adjustment Qty', category: 'adjustments', visible: false, required: false },
        { id: 'positiveAdjustmentCost', name: 'Positive Adjustment Cost', category: 'adjustments', visible: false, required: false },
        { id: 'negativeAdjustmentQty', name: 'Negative Adjustment Qty', category: 'adjustments', visible: false, required: false },
        { id: 'negativeAdjustmentCost', name: 'Negative Adjustment Cost', category: 'adjustments', visible: false, required: false },

        // Closing Stock
        { id: 'closingQty', name: 'Closing Stock', category: 'closing', visible: true, required: true },
        { id: 'averageCost', name: 'Average Cost', category: 'closing', visible: true, required: false },
        { id: 'closingCost', name: 'Closing Cost', category: 'closing', visible: true, required: true },
        { id: 'closingSalesValue', name: 'Closing Value', category: 'closing', visible: true, required: false },

        // Transfer related (hidden by default)
        { id: 'quantityToTransfer', name: 'Quantity to Transfer', category: 'transfer', visible: false, required: false },
        { id: 'transferCost', name: 'Transfer Cost', category: 'transfer', visible: false, required: false }
    ]);

    // Load saved column preferences on component mount
    useEffect(() => {
        const savedColumns = localStorage.getItem('inventoryStockColumns');
        if (savedColumns) {
            setAvailableColumns(JSON.parse(savedColumns));
        }
    }, []);

    // Save column preferences when they change
    const saveColumnPreferences = (columns) => {
        setAvailableColumns(columns);
        localStorage.setItem('inventoryStockColumns', JSON.stringify(columns));
    };

    // Toggle column visibility
    const toggleColumnVisibility = (columnId) => {
        const updatedColumns = availableColumns.map(col =>
            col.id === columnId ? { ...col, visible: !col.visible } : col
        );
        saveColumnPreferences(updatedColumns);
    };

    // Reset to default columns
    const resetToDefaultColumns = () => {
        const defaultColumns = availableColumns.map(col => ({
            ...col,
            visible: col.required || col.visibleByDefault
        }));
        saveColumnPreferences(defaultColumns);
    };

    // Get visible columns for the table
    const visibleColumns = availableColumns.filter(col => col.visible);

    // Group columns by category for the column manager
    const columnsByCategory = availableColumns.reduce((acc, column) => {
        if (!acc[column.category]) {
            acc[column.category] = [];
        }
        acc[column.category].push(column);
        return acc;
    }, {});





    // Memoize dateRange to prevent unnecessary effect re-runs
    // const stableDateRange = useMemo(() => ({
    //     startDate: dateRange.startDate,
    //     endDate: dateRange.endDate
    // }), [dateRange.startDate.getTime(), dateRange.endDate.getTime()]);

    // Periodic background refresh, re-fetches on whatever date range was
    // last actually Applied, not the live draft in the date inputs, so
    // typing/picking a new date doesn't itself trigger a server call.
    const storedCompany = window.localStorage.getItem('sessn-cmp')
    // The report writes stock figures back into products, so the effect
    // cannot depend on the list itself without looping. It starts once the
    // list has loaded (products.length) and reads the latest list from here.
    const productsRef = useRef(products)
    productsRef.current = products
    useEffect(() => {
        const cmp_val = window.localStorage.getItem('sessn-cmp');
        const products = productsRef.current;
        if (!isTransferClicked) {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
            }
            if (cmp_val && products.length) {
                getProductsStockReport(cmp_val, products, {
                    startDate: inventoryDateRange.startDate,
                    endDate: inventoryDateRange.endDate
                });
                intervalRef.current = setInterval(() => {
                    getProductsStockReport(cmp_val, productsRef.current, {
                        startDate: inventoryDateRange.startDate,
                        endDate: inventoryDateRange.endDate
                    });
                }, intervalPeriod);
            }
            return () => {
                if (intervalRef.current) {
                    clearInterval(intervalRef.current);
                }
            };
        } else {
            if (intervalRef.current) {
                clearInterval(intervalRef.current);
            }
        }
        // getProductsStockReport is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany, isTransferClicked, inventoryDateRange, products.length, intervalPeriod]);

    // Clamp dateRange/inventoryDateRange for non-admin users on mount
    useEffect(() => {
        if (companyRecord && isNonAdmin) {
            const bounds = getNonAdminDateBounds();
            setDateRange(prev => ({ ...prev, startDate: bounds.start, endDate: bounds.end }));
            setInventoryDateRange(prev => ({ ...prev, startDate: bounds.start, endDate: bounds.end }));
        }
        // getNonAdminDateBounds is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companyRecord, allowBacklogs, setInventoryDateRange, isNonAdmin]);

    // Auto-clear the Apply Filters success/error status after a few seconds;
    // 'loading' clears itself when the request settles, not on a timer.
    useEffect(() => {
        if (applyStatus !== 'success' && applyStatus !== 'error') return;
        if (applyStatusTimeoutRef.current) clearTimeout(applyStatusTimeoutRef.current);
        applyStatusTimeoutRef.current = setTimeout(() => {
            setApplyStatus('idle');
            setApplyMessage('');
        }, 4000);
        return () => {
            if (applyStatusTimeoutRef.current) clearTimeout(applyStatusTimeoutRef.current);
        };
    }, [applyStatus]);

    // useEffect(() => {
    //     if (products){
    //         getProductsStockReport(cmp_val, products, {
    //             startDate: dateRange.startDate,
    //             endDate: dateRange.endDate
    //         });
    //     }
    // }, []);
    useEffect(() => {
        if (settings.length) {
            const wrhSetFilt = settings.filter(setting => setting.name === 'warehouses');
            delete wrhSetFilt[0]?._id;
            setWrhs(wrhSetFilt[0].name ? [...wrhSetFilt[0].warehouses] : []);

            const wrhCatFilt = settings.filter(setting => setting.name === 'product_categories');
            delete wrhCatFilt[0]?._id;
            setCategories(wrhCatFilt[0].name ? [...wrhCatFilt[0].categories] : []);
        }
    }, [settings]);

    // A transfer the server posted the moment it was finally approved
    // (Settings > Approval Rules) shows up in the stock straight away.
    useEffect(() => {
        const refresh = (event) => {
            if (event.detail?.module !== 'inventory' || !company) return
            getProductsStockReport(company, products, { startDate: inventoryDateRange.startDate, endDate: inventoryDateRange.endDate })
            getApprovals(company, companyRecord)
        }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, products, inventoryDateRange])

    const resetCount = () => {
        let defaultEntries = []
        products.forEach(product => {
            if (product.type === 'goods') {
                defaultEntries.push({
                    productId: product.i_d,
                    quantityToTransfer: 0,
                    transferCost: 0,
                    type: product.type
                })
            }
        })
        setTransferEntries(defaultEntries);
    };

    useEffect(() => {
        if (isTransferClicked) {
            resetCount();
            setAvailableColumns((prevColumns) => {
                const columns = prevColumns.map(column => ({
                    ...column,
                    visible: column.visible || ['quantityToTransfer', 'transferCost'].includes(column.id)
                }))
                // console.log('availableColumns', columns.filter(col => col.visible))
                return columns;
            })
        }
        // resetCount is remade on every render, so listing it would rerun this each
        // render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isTransferClicked]);

    useEffect(() => {
        if (isSaveClicked) {
            handleTransfer();
        }
        // handleTransfer is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isSaveClicked])

    useEffect(() => {
        const fetchData = async () => {
            if (company) {
                setIsLoading(true);

                try {
                    // First get warehouses and categories
                    await Promise.all([getWarehouses(), getCategories()]);

                    // Then get products with stock data using the stock report
                    // const products = await getProducts(company);
                    if (products && products.length) {
                        // Use getProductsStockReport instead of getProductsWithStock
                        getProductsStockReport(company, products, {
                            startDate: inventoryDateRange.startDate,
                            endDate: inventoryDateRange.endDate
                        });
                        // console.log(productsWithStock)
                        // Update products with the stock data
                        // if (productsWithStock) {
                        //     setProducts(productsWithStock);
                        // }
                    }
                } catch (error) {
                    console.error('Error fetching data:', error);
                    setAlertState('error');
                    setAlert('Failed to load inventory data');
                    setAlertTimeout(2000);
                } finally {
                    setIsLoading(false);
                }
            }
        };

        fetchData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company]);

    const handleInputChange = ({ e, productId, costPrice }) => {
        const { name, value } = e.target;
        let index
        transferEntries.forEach((entry, i) => {
            if (entry.productId === productId) {
                index = i;
            }
        });
        if (name === 'quantityToTransfer') {
            const transferCost = value * costPrice;
            setTransferEntries((transferEntries) => {
                const newEntries = [...transferEntries];
                newEntries[index] = {
                    ...newEntries[index],
                    quantityToTransfer: value,
                    transferCost: transferCost
                };
                return newEntries;
            });
        }
    };

    const handleTransfer = async () => {
        const validEntries = transferEntries.filter((entry) => {
            return (entry.quantityToTransfer > 0 && entry.type === 'goods')
        });
        const insufficientProducts = [];
        if (validEntries.length > 0 && fromWarehouse && toWarehouse) {
            // Validate if the warehouse selected as fromWarehouse has availableQuantity >= quantityToTransfer specified for each product
            for (const entry of validEntries) {
                const { productId, quantityToTransfer } = entry;
                const product = products.find(p => p.i_d === productId);
                if (product) {
                    let countBaseQuantity = 0;
                    const { closingQty } = product.locationStockDetails?.[fromWarehouse] || { closingCost: 0, closingQty: 0 }
                    countBaseQuantity = Number(closingQty || 0);
                    if (countBaseQuantity < Number(quantityToTransfer)) {
                        insufficientProducts.push(productId);
                    }
                }
            }

            // If there are products with insufficient quantity, display an error message
            if (insufficientProducts.length > 0) {
                setAlertState('error');
                setAlert(`Insufficient quantity in the selected warehouse for the following products: ${insufficientProducts.join(', ')}`);
                setAlertTimeout(3000);
                setIsSaveValue(false)
                return;
            }

            const transferReference = `TRF-${Date.now()}`;
            const transferDocuments = validEntries.flatMap((entry) => {
                const { productId, quantityToTransfer, transferCost } = entry;
                const product = products.find(p => p.i_d === productId);
                if (!product) return [];
                const createdAt = new Date().getTime();
                const costPrice = Number(quantityToTransfer || 0) ? Number(transferCost || 0) / Number(quantityToTransfer || 1) : Number(product.costPrice || 0);
                return [
                    {
                        productId: productId,
                        name: product.name || product.productName || productId,
                        productName: product.name || product.productName || productId,
                        location: fromWarehouse,
                        warehouse: fromWarehouse,
                        entryType: 'Shipment',
                        documentType: 'Transfer Shipment',
                        transferTo: toWarehouse,
                        quantity: Number(quantityToTransfer || 0) * -1,
                        baseQuantity: quantityToTransfer * -1,
                        costPrice,
                        totalCost: transferCost * -1,
                        createdAt: createdAt,
                        handlerId: companyRecord?.emailid,
                        postingDate: postingDate,
                        postingStamp: new Date(postingDate),
                        referenceNo: transferReference,
                        source: 'internal-transfer',
                    },
                    {
                        productId: productId,
                        name: product.name || product.productName || productId,
                        productName: product.name || product.productName || productId,
                        location: toWarehouse,
                        warehouse: toWarehouse,
                        entryType: 'Receipt',
                        documentType: 'Transfer Receipt',
                        tranferFrom: fromWarehouse,
                        transferFrom: fromWarehouse,
                        quantity: Number(quantityToTransfer || 0),
                        baseQuantity: quantityToTransfer,
                        costPrice,
                        totalCost: transferCost,
                        createdAt: createdAt,
                        handlerId: companyRecord?.emailid,
                        postingDate: postingDate,
                        postingStamp: new Date(postingDate),
                        referenceNo: transferReference,
                        source: 'internal-transfer',
                    }
                ];
            });

            const postTransferDocuments = async () => {
                // The requester may post their own approved transfer, as
                // in every other module, when it is not posted on approval.
                if (companyRecord?.permissions?.includes('allow_transfer_posts') || companyRecord?.status === 'admin' || (transferApproval?.approved && isOwnApproval(transferApproval))){

                    setAlertState('info');
                    setAlert('Transferring products...');
                    setAlertTimeout(100000)
                    let countSuccess = 0;
                    for (const transferDocument of transferDocuments) {
                        const resps = await fetchServer("POST", {
                            database: company,
                            collection: "InventoryTransactions",
                            update: transferDocument
                        }, "createDoc", server);
                        if (resps.err || resps.error) {
                            setAlertState('error');
                            setAlert(resps.mess || resps.message || 'Transfer posting failed');
                            setAlertTimeout(3000);
                            setIsOnView(false);
                            setIsSaveValue(false);
                            setIsTransferValue(false);
                            setFromWarehouse('');
                            setToWarehouse('');
                            return;
                        } else {
                            countSuccess++;
                            setAlertState('success');
                            setAlert(`${Math.ceil(countSuccess / 2)}/${validEntries.length} product(s) transferred successfully`);
                            setAlertTimeout(100000);
                        }
                    }
                    if (countSuccess !== transferDocuments.length) return;
                    setAlertState('success');
                    setAlert('All Products Transfered Successful!');
                    setAlertTimeout(1000);
                    setIsOnView(false);
                    setIsSaveValue(false);
                    setIsTransferValue(false);
                    setFromWarehouse('');
                    setToWarehouse('');
                    getProductsStockReport(company, products, {
                        startDate: inventoryDateRange.startDate,
                        endDate: inventoryDateRange.endDate
                    })
                    getApprovals(company, companyRecord)
                    resetCount();
                }else{
                    setAlertState('error')
                    setAlert('You are not allowed to post internal transfers')
                    setAlertTimeout(4000)
                }
            }

            const approvalPayload = {
                fromWarehouse,
                toWarehouse,
                referenceNo: transferReference,
                entries: validEntries.map((entry) => {
                    const product = products.find((product) => product.i_d === entry.productId) || {};
                    return {
                        ...entry,
                        productName: product.name || product.productName || entry.productId,
                    };
                }),
                transactions: transferDocuments,
            };

            await runApprovalWorkFlow(
                postingDate,
                transferApproval,
                'inventory',
                'posttransfer',
                approvalPayload,
                postTransferDocuments,
                transferReference
            );
            setIsSaveValue(false);
        } else {
            setAlertState('error');
            setAlert('Please fill all fields!');
            setAlertTimeout(2000);
            setIsSaveValue(false);
        }
    };

    const handleDateChange = (e) => {
        const { name, value } = e.target;
        // Prepare tentative new range
        let newStart = name === 'startDate' ? value : dateRange.startDate;
        let newEnd = name === 'endDate' ? value : dateRange.endDate;
        if (isNonAdmin) {
            const bounds = getNonAdminDateBounds();
            if (newStart < bounds.start) newStart = bounds.start;
            if (newEnd > bounds.end) newEnd = bounds.end;
        }
        if (newEnd < newStart) newEnd = newStart;
        setDateRange({ startDate: newStart, endDate: newEnd });
    };

    const withApplyTimeout = (promise, timeoutMs = 60000) => {
        let timeoutId;
        const timeout = new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('Request timed out')), timeoutMs);
        });
        return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
    };

    // Apply Filters: the only thing here that actually needs a server round
    // trip is the date range (Warehouse/Category/Search already filter the
    // already-loaded products instantly, client-side). Guarded by
    // applyStatus === 'loading' so a double-click (or an impatient second
    // click) can't fire a second overlapping request.
    const handleApplyFilters = async () => {
        if (applyStatus === 'loading') return;
        let newStart = dateRange.startDate;
        let newEnd = dateRange.endDate;
        if (isNonAdmin) {
            const bounds = getNonAdminDateBounds();
            if (newStart < bounds.start) newStart = bounds.start;
            if (newEnd > bounds.end) newEnd = bounds.end;
        }
        if (newEnd < newStart) newEnd = newStart;
        const nextRange = { startDate: newStart, endDate: newEnd };

        setSearchTerm('');
        setDateRange(nextRange);
        setInventoryDateRange(nextRange);
        setApplyStatus('loading');
        setApplyMessage('Fetching updated data...');

        try {
            await withApplyTimeout(getProductsStockReport(company, products, {
                startDate: nextRange.startDate,
                endDate: nextRange.endDate
            }));
            setApplyStatus('success');
            setApplyMessage('Data updated successfully.');
        } catch (error) {
            console.error('Apply Filters failed:', error);
            setApplyStatus('error');
            // getProductsStockReport swallows its own internal errors (shows
            // its own alert and resolves normally), a rejection reaching
            // here is almost always this request's own timeout firing on a
            // heavy/wide date range, so surface the real reason instead of a
            // generic message.
            setApplyMessage(
                error?.message === 'Request timed out'
                    ? 'Timed out waiting for the server. Try a narrower date range.'
                    : `Failed to fetch updated data${error?.message ? `: ${error.message}` : '.'}`
            );
        }
    };

    // Format currency values
    const formatCurrency = (value) => {
        if (value === undefined || value === null) return '0.00';
        return parseFloat(value).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    };

    const getCompanyInfo = () => {
        // Use companyRecord if available, otherwise fall back to company or default values
        const companyData = companyRecord || company || {};
        return {
            name: companyData.name || settings?.companyName || 'Company Name',
            address: companyData.address || settings?.companyAddress || 'Company Address',
            phone: companyData.phone || settings?.companyPhone || 'Phone Number',
            email: companyData.email || settings?.companyEmail || 'email@example.com',
            logoUrl: centralCompany?.logoUrl || companyData.logoUrl || null
        };
    };

    const prepareExportData = () => {
        const searchLower = searchTerm.toLowerCase();
        return products
            .filter(prflt => {
                if (curCategory !== 'all' && prflt.category !== curCategory) return false;
                if (curWarehouse !== 'all' && prflt.locationStockDetails?.[curWarehouse] === undefined) return false;
                if (searchTerm && !((prflt.name || '').toLowerCase().includes(searchLower) || (prflt.i_d || '').toLowerCase().includes(searchLower))) return false;
                return prflt.type === 'goods';
            })
            .map(item => {
                // Get warehouse-specific data if a specific warehouse is selected
                const warehouseData = curWarehouse !== 'all' ? item.locationStockDetails?.[curWarehouse] : item.stockSummary;

                // Map all required fields and ensure consistent naming
                const mappedItem = {
                    // Basic Info
                    i_d: item.i_d || '',
                    name: item.name || item.itemName || '',
                    code: item.code || item.itemCode || '',
                    category: item.category || item.itemGroup || '',
                    salesUom: item.salesUom || 'Nos',
                    description: item.description || '',

                    // Opening Stock
                    openingQuantity: warehouseData?.openingQuantity || 0,
                    openingCost: warehouseData?.openingCost || 0,

                    // Purchases
                    purchasedQty: warehouseData?.purchasedQty || 0,
                    purchaseCost: warehouseData?.purchaseCost || 0,

                    // Transfers
                    transferInQty: warehouseData?.transferInQty || 0,
                    transferOutQty: warehouseData?.transferOutQty || 0,

                    // Sales
                    soldQty: warehouseData?.soldQty || 0,
                    salesValue: warehouseData?.salesValue || 0,
                    costOfGoodsSold: warehouseData?.costOfGoodsSold || 0,

                    // Adjustments
                    netAdjustmentQty: warehouseData?.netAdjustmentQty || 0,
                    netAdjustmentCost: warehouseData?.netAdjustmentCost || 0,
                    positiveAdjustmentQty: warehouseData?.positiveAdjustmentQty || 0,
                    positiveAdjustmentCost: warehouseData?.positiveAdjustmentCost || 0,
                    negativeAdjustmentQty: warehouseData?.negativeAdjustmentQty || 0,
                    negativeAdjustmentCost: warehouseData?.negativeAdjustmentCost || 0,

                    // Closing Stock
                    closingQty: warehouseData?.closingQty || 0,
                    averageCost: warehouseData?.averageCost || 0,
                    closingCost: warehouseData?.closingCost || 0,
                    closingSalesValue: warehouseData?.closingSalesValue || 0,

                    // Transfer related
                    quantityToTransfer: 0,
                    transferCost: 0,

                    // Additional fields for backward compatibility
                    quantity: parseFloat(warehouseData?.closingQty || 0),
                    cost: parseFloat(warehouseData?.averageCost || 0),
                    value: parseFloat(warehouseData?.closingCost || 0)
                };

                // Add warehouse specific quantities if available
                // if (item.warehouseData) {
                //     Object.entries(item.warehouseData).forEach(([warehouseId, whData]) => {
                //         mappedItem[`wh_${warehouseId}_qty`] = parseFloat(whData.quantity || 0);
                //         mappedItem[`wh_${warehouseId}_value`] = parseFloat(whData.value || 0);
                //     });
                // }

                return mappedItem;
            });
    };

    const handleExportPDF = async () => {
        setIsExporting(true);
        try {
            const visibleData = prepareExportData();
            // const exportDateRange = {
            //     startDate: formatDate(dateRange.startDate, 'yyyy-MM-dd'),
            //     endDate: formatDate(dateRange.endDate, 'yyyy-MM-dd')
            // };

            // Get columns with proper formatting
            const exportColumns = availableColumns
                .filter(col => col.visible || col.required)
                .map(col => {
                    // Map column IDs to their corresponding data properties
                    const columnMap = {
                        'i_d': 'i_d',
                        'name': 'name',
                        'code': 'code',
                        'category': 'category',
                        'openingQuantity': 'openingQuantity',
                        'openingCost': 'openingCost',
                        'purchasedQty': 'purchasedQty',
                        'purchaseCost': 'purchaseCost',
                        'transferInQty': 'transferInQty',
                        'transferOutQty': 'transferOutQty',
                        'soldQty': 'soldQty',
                        'salesValue': 'salesValue',
                        'costOfGoodsSold': 'costOfGoodsSold',
                        'netAdjustmentQty': 'netAdjustmentQty',
                        'netAdjustmentCost': 'netAdjustmentCost',
                        'closingQty': 'closingQty',
                        'averageCost': 'averageCost',
                        'closingCost': 'closingCost',
                        'closingSalesValue': 'closingSalesValue'
                    };

                    return {
                        ...col,
                        // Use the mapped reference or fall back to the column ID
                        reference: columnMap[col.id] || col.id,
                        // Mark numeric columns for proper formatting
                        numeric: ['quantity', 'cost', 'value', 'qty', 'amount', 'price'].some(term =>
                            (col.id || col.reference || '').toLowerCase().includes(term)
                        )
                    };
                });

            // Prepare filter information
            const filters = {
                category: curCategory !== 'all' ? categories.find(c => c.code === curCategory)?.name || curCategory : null,
                warehouse: curWarehouse !== 'all' ? warehouses.find(w => w.code === curWarehouse)?.name || curWarehouse : null
            };

            await generatePDF(
                visibleData,
                exportColumns,
                getCompanyInfo(),
                inventoryDateRange,
                'Stock Report',
                filters
            );
        } catch (error) {
            console.error('Error generating PDF:', error);
            setAlertState('error');
            setAlert('Failed to generate PDF. Please try again.');
            setAlertTimeout(2000);
        } finally {
            setIsExporting(false);
        }
    };

    const handleExportExcel = async () => {
        setIsExporting(true);
        try {
            const visibleData = prepareExportData();
            // const exportDateRange = {
            //     startDate: formatDate(dateRange.startDate, 'yyyy-MM-dd'),
            //     endDate: formatDate(dateRange.endDate, 'yyyy-MM-dd')
            // };

            // Get columns with proper formatting
            const exportColumns = availableColumns
                .filter(col => col.visible || col.required)
                .map(col => {
                    // Map column IDs to their corresponding data properties
                    const columnMap = {
                        'i_d': 'i_d',
                        'name': 'name',
                        'code': 'code',
                        'category': 'category',
                        'openingQuantity': 'openingQuantity',
                        'openingCost': 'openingCost',
                        'purchasedQty': 'purchasedQty',
                        'purchaseCost': 'purchaseCost',
                        'transferInQty': 'transferInQty',
                        'transferOutQty': 'transferOutQty',
                        'soldQty': 'soldQty',
                        'salesValue': 'salesValue',
                        'costOfGoodsSold': 'costOfGoodsSold',
                        'netAdjustmentQty': 'netAdjustmentQty',
                        'netAdjustmentCost': 'netAdjustmentCost',
                        'closingQty': 'closingQty',
                        'averageCost': 'averageCost',
                        'closingCost': 'closingCost',
                        'closingSalesValue': 'closingSalesValue'
                    };

                    return {
                        ...col,
                        // Use the mapped reference or fall back to the column ID
                        reference: columnMap[col.id] || col.id,
                        // Mark numeric columns for proper formatting
                        numeric: ['quantity', 'cost', 'value', 'qty', 'amount', 'price'].some(term =>
                            (col.id || col.reference || '').toLowerCase().includes(term)
                        )
                    };
                });

            // Prepare filter information
            const filters = {
                category: curCategory !== 'all' ? categories.find(c => c.code === curCategory)?.name || curCategory : null,
                warehouse: curWarehouse !== 'all' ? warehouses.find(w => w.code === curWarehouse)?.name || curWarehouse : null
            };

            await generateExcel(
                visibleData,
                exportColumns,
                getCompanyInfo(),
                inventoryDateRange,
                'Stock Report',
                filters
            );
        } catch (error) {
            console.error('Error generating Excel:', error);
            setAlertState('error');
            setAlert('Failed to generate Excel. Please try again.');
            setAlertTimeout(2000);
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <div className='adjustments'>
            {showColumnManager && (
                <div className="column-manager-overlay" onClick={() => setShowColumnManager(false)}>
                    <div className="column-manager" onClick={e => e.stopPropagation()}>
                        <div className="column-manager-header">
                            <h3 className="column-manager-title">Manage Columns</h3>
                            <button className="column-manager-close" onClick={() => setShowColumnManager(false)}>&times;</button>
                        </div>
                        <div className="column-manager-body">
                            {Object.entries(columnsByCategory).map(([category, columns]) => (
                                <div key={category} className="column-category">
                                    <h4 className="column-category-title">{category}</h4>
                                    <div className="column-list">
                                        {columns.map(column => (
                                            <div key={column.id} className="column-item">
                                                <input
                                                    type="checkbox"
                                                    id={`col-${column.id}`}
                                                    checked={column.visible}
                                                    onChange={() => toggleColumnVisibility(column.id)}
                                                    disabled={column.required}
                                                    className="column-checkbox"
                                                />
                                                <label htmlFor={`col-${column.id}`} className="column-label">
                                                    {column.name}
                                                    {column.required && <span className="column-required">(required)</span>}
                                                </label>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="column-manager-footer">
                            <button className="column-manager-button" onClick={resetToDefaultColumns}>Reset to Default</button>
                            <button className="column-manager-button primary" onClick={() => setShowColumnManager(false)}>Apply</button>
                        </div>
                    </div>
                </div>
            )}
            <div className='filter-section'>

                <div className="export-controls">
                    {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('export_inventory_report')) && <>
                        <button
                            className="export-button"
                            onClick={handleExportPDF}
                            disabled={isExporting}
                            title="Export to PDF"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="7 10 12 15 17 10"></polyline>
                                <line x1="12" y1="15" x2="12" y2="3"></line>
                            </svg>
                            PDF
                        </button>
                        <button
                            className="export-button"
                            onClick={handleExportExcel}
                            disabled={isExporting}
                            title="Export to Excel"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                <polyline points="14 2 14 8 20 8"></polyline>
                                <line x1="12" y1="18" x2="12" y2="12"></line>
                                <line x1="9" y1="15" x2="15" y2="15"></line>
                            </svg>
                            Excel
                        </button>
                    </>}
                    <button
                        className="column-manager-toggle"
                        onClick={() => setShowColumnManager(true)}
                        title="Manage Columns"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                            <line x1="9" y1="3" x2="9" y2="21"></line>
                            <line x1="9" y1="9" x2="21" y2="9"></line>
                            <line x1="9" y1="15" x2="21" y2="15"></line>
                        </svg>
                        Manage Columns
                    </button>
                    <button
                        className="action-btn"
                        onClick={async () => {
                            if (!company || !companyRecord?.emailid) return;
                            setIsSyncing(true);
                            setAlertState('info');
                            setAlert('Syncing offline Inventory changes...');
                            setAlertTimeout(10000);
                            try {
                                const results = await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                                await refreshStockData();
                                if (Array.isArray(results)) {
                                    const failed = results.filter(r => r.status === 'error');
                                    if (failed.length) {
                                        setAlertState('error');
                                        setAlert(`${failed.length} change(s) failed to sync; retry later.`);
                                        setAlertTimeout(5000);
                                    } else {
                                        setAlertState('success');
                                        setAlert('Offline Inventory Sync complete');
                                        setAlertTimeout(1000);
                                    }
                                } else {
                                    setAlertState('success');
                                    setAlert('Offline Inventory Sync complete');
                                    setAlertTimeout(1000);
                                }
                            } catch (e) {
                                setAlertState('error');
                                setAlert('Offline Inventory Sync failed. Please try again.');
                                setAlertTimeout(3000);
                            } finally { setIsSyncing(false) }
                        }}
                        disabled={isSyncing}
                    >
                        {isSyncing ? 'Syncing...' : 'Sync()'}
                    </button>
                </div>
                <div className='filter-header'>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
                    </svg>
                    Filters
                </div>
                <div className='filter-row'>
                    <div className="filter-group filter-group-daterange">
                        <label>Date Range</label>
                        <div className="date-range">
                            <input
                                type="date"
                                name="startDate"
                                value={dateRange.startDate}
                                onChange={handleDateChange}
                                className="date-input"
                                min={isNonAdmin ? getNonAdminDateBounds().start : undefined}
                                max={isNonAdmin ? getNonAdminDateBounds().end : undefined}
                            />
                            <span>to</span>
                            <input
                                type="date"
                                name="endDate"
                                value={dateRange.endDate}
                                onChange={handleDateChange}
                                className="date-input"
                                min={dateRange.startDate}
                                max={isNonAdmin ? getNonAdminDateBounds().end : undefined}
                            />
                        </div>
                    </div>

                    <div className='filter-group'>
                        <label>Warehouse</label>
                        <div className='filter-select-container'>
                            <select
                                className='filter-select'
                                value={curWarehouse}
                                onChange={(e) => {
                                    const name = e.target.value;
                                    setCurWarehouse(name);
                                }}
                            >
                                <option value='all'>All Warehouses</option>
                                {wrhs.map((wrh) => (
                                    !isTransferClicked || fromWarehouse === wrh.name || toWarehouse === wrh.name ? (
                                        <option key={wrh.name} value={wrh.name}>
                                            {wrh.name.toUpperCase()}
                                        </option>
                                    ) : null
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className='filter-group'>
                        <label>Category</label>
                        <div className='filter-select-container'>
                            <select
                                className='filter-select'
                                value={curCategory}
                                onChange={(e) => setCurCategory(e.target.value)}
                            >
                                <option value='all'>All Categories</option>
                                {categories.map((cat) => (
                                    <option key={cat.code} value={cat.code}>
                                        {cat.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className='filter-group'>
                        <label>Search Product</label>
                        <input
                            className='filter-input'
                            type='text'
                            placeholder='Search by name or ID...'
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                </div>
                <div className="filter-apply-row">
                    <button
                        type="button"
                        className="apply-filters-btn"
                        onClick={handleApplyFilters}
                        disabled={applyStatus === 'loading'}
                    >
                        {applyStatus === 'loading' ? 'Applying...' : 'Apply Filters'}
                    </button>
                    {applyStatus !== 'idle' && (
                        <span className={`filter-apply-status filter-apply-status-${applyStatus}`}>
                            {applyStatus === 'loading' && <span className="filter-apply-spinner" />}
                            {applyMessage}
                        </span>
                    )}
                </div>
            </div>

            <div className='adj-right-header'>
            {isTransferClicked && <div className='transfer-section'>
                <div className="transfer-header-group">
                    <h4>Internal Transfer</h4>
                    <span className="transfer-subtitle">Move products between warehouses</span>
                    <span className="transfer-subtitle">{canPostTransferDirectly ? 'You can post transfers directly.' : 'Your transfer will be routed for approval before posting.'}</span>
                </div>
                <div className='transfer-inputs-row'>
                    <div className='otherInpCov'>
                        <label>From Warehouse</label>
                        <select className='otherInp stockOtherInp' value={fromWarehouse} onChange={(e) => {
                            setFromWarehouse(e.target.value)
                            setCurWarehouse(e.target.value)
                        }}>
                            <option value=''>Select Origin</option>
                            {wrhs.map(wrh => (
                                <option key={wrh.name} value={wrh.name}>{wrh.name}</option>
                            ))}
                        </select>
                    </div>
                    <div className="transfer-arrow-icon">
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="5" y1="12" x2="19" y2="12"></line>
                            <polyline points="12 5 19 12 12 19"></polyline>
                        </svg>
                    </div>
                    <div className='otherInpCov'>
                        <label>To Warehouse</label>
                        <select className='otherInp stockOtherInp' value={toWarehouse} onChange={(e) => setToWarehouse(e.target.value)}>
                            <option value=''>Select Destination</option>
                            {wrhs.map(wrh => (
                                <option key={wrh.name} value={wrh.name}>{wrh.name}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>}

                <div className='adj-right'>
                    {(() => {
                        const effectiveSearch = (searchQuery || searchTerm).toLowerCase();
                        const filteredProducts = isLoading ? [] : products.filter(prflt => {
                            if (curCategory !== 'all' && prflt.category !== curCategory) return false;
                            if (curWarehouse !== 'all' && prflt.locationStockDetails?.[curWarehouse] === undefined) return false;
                            if (effectiveSearch && !((prflt.name || '').toLowerCase().includes(effectiveSearch) || (prflt.i_d || '').toLowerCase().includes(effectiveSearch))) return false;
                            return prflt.type === 'goods';
                        });

                        return visibleColumns.map((col) => {
                            if (!col.visible) return null;
                            
                            // Calculate totals for numeric columns
                            let columnTotal = 0;
                            if (col.id) {
                                columnTotal = filteredProducts.reduce((sum, product) => {
                                    let stockData = { ...(product.stockSummary || {}) };
                                    if (curWarehouse !== 'all') {
                                        const locationData = product.locationStockDetails?.[curWarehouse] || {};
                                        stockData = { ...stockData, ...locationData };
                                    }
                                    const value = stockData[col.id] || 0;
                                    return sum + (typeof value === 'number' ? value : 0);
                                }, 0);
                            }


                        return (
                            <div className='adj-right-content' key={col.id}>
                                <div className='colname stockColname'>{col.name}</div>
                                {(isLoading && filteredProducts.length === 0) ? (
                                    <div className='colrows'>Loading...</div>
                                ) : filteredProducts.map((product, index1) => {

                                    // Get stock summary for the current warehouse or all warehouses
                                    let stockData = { ...(product.stockSummary || {}) };

                                    // If a specific warehouse is selected, use its data
                                    if (curWarehouse !== 'all') {
                                        const locationData = product.locationStockDetails?.[curWarehouse] || {};
                                        stockData = { ...locationData };
                                    }


                                    // Handle different column types
                                    if (col.id === 'quantityToTransfer') {
                                        return (
                                            <div key={index1}>
                                                <input
                                                    className='countedInp stockCountedInp'
                                                    type='number'
                                                    name='quantityToTransfer'
                                                    placeholder={product.name}
                                                    value={transferEntries.find(entry => product.i_d === entry.productId)?.quantityToTransfer || ''}
                                                    onChange={(e) => handleInputChange({
                                                        e,
                                                        productId: product.i_d,
                                                        costPrice: stockData.averageCost || 0
                                                    })}
                                                />
                                            </div>
                                        );
                                    } else if (col.id === 'transferCost') {
                                        return (
                                            <div className='colrows' key={index1}>
                                                {formatCurrency(transferEntries.find(entry => product.i_d === entry.productId)?.transferCost || 0)}
                                            </div>
                                        );
                                    } else if (col.id in stockData) {
                                        // Handle numeric values with formatting
                                        const value = stockData[col.id];
                                        if (typeof value === 'number') {
                                            if (['openingCost', 'purchaseCost', 'salesValue', 'costOfGoodsSold',
                                                'netAdjustmentCost', 'closingCost', 'closingSalesValue'].includes(col.id)) {
                                                return <div className='colrows' key={index1}>{formatCurrency(value)}</div>;
                                            }
                                            return <div className='colrows' key={index1}>{value.toLocaleString()}</div>;
                                        }
                                        return <div className='colrows' key={index1}>{value || '0'}</div>;
                                    } else if (col.id in product) {
                                        // Handle product properties
                                        return <div className='colrows' key={index1}>{product[col.id] || ''}</div>;
                                    } else {
                                        return <div className='colrows' key={index1}>-</div>;
                                    }
                                })}
                                {/* Totals Row */}
                                {filteredProducts.length > 0 && (
                                    <div className='colrows total-row'>
                                        {['openingCost', 'purchaseCost', 'salesValue', 'costOfGoodsSold',
                                            'netAdjustmentCost', 'closingCost', 'closingSalesValue'].includes(col.reference)
                                            ? formatCurrency(columnTotal)
                                            : (typeof columnTotal === 'number'
                                                ? columnTotal.toLocaleString()
                                                : columnTotal || '0')
                                        }
                                    </div>
                                )}
                            </div>
                        );
                        })
                    })()}
                </div>

            </div>
        </div>
    );
};

export default Stock;
