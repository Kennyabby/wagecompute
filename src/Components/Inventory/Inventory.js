import './Inventory.css'

import { useState, useEffect, useContext, useRef } from "react";
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../utils/exportAddress';
import ContextProvider from "../../Resources/ContextProvider";
import useOpenApproval from "../../Resources/useOpenApproval";
import Products from './Products/Products';
import Adjustments from './Operations/Adjustments/Adjustments';
import ProductionOrders from './Operations/ProductionOrders/ProductionOrders';
import Measures from './Settings/Measures/Measures';
import TransactionHistory from './TransactionHistory/TransactionHistory';
import { MdArrowBackIosNew, MdArrowForwardIos } from "react-icons/md";
import { PiCards } from "react-icons/pi";
import { FaThList } from "react-icons/fa";
import Stock from './Stock/Stock';
import { FaCloudArrowUp } from "react-icons/fa6";
import { IoIosSettings } from "react-icons/io";

const Inventory = ()=>{
    
    const {storePath,
        companyRecord, centralCompany,
        products, canApproveSection
    } = useContext(ContextProvider)

    const targetRef = useRef(null)
    const [postingDate, setPostingDate] = useState(new Date(Date.now()).toISOString().slice(0,10))
    const [view, setView] = useState('')
    const [popModal, setPopModal] = useState('')
    const [isNewView, setIsNewView] = useState(false)
    const [isOnView, setIsOnView] = useState(false)
    const [clickedLabel, setClickedLabel] = useState('Overview')
    const [isSaveValue, setIsSaveValue] = useState(false)
    const [isDeleteValue, setIsDeleteValue] = useState(false)
    const [isImportValue, setIsImportValue] = useState(false)
    const [isTransferValue, setIsTransferValue] = useState(false)
    const [isBomValue, setIsBomValue] = useState(false)
    const [settingsDrop, setSettingsDrop] = useState(false)
    const [productView,setProductView] = useState('list')
    const [curProduct, setCurProduct] = useState(null)
    const [searchQuery, setSearchQuery] = useState('')

    const [dropLabel, setDropLabel] = useState(null)
    const dropMenu = {
        Overview:[],
        Operations:['Adjustments','Production Orders','Assembly Orders','Damage/Loss Notes','Receipts','Deliveries','Internal'],
        Products:[],
        Reporting:['Stock','Transaction History','Locations','Moves History'],
        Settings:['Warehouses','Locations','Unit of Measures']
    }
    
    const popModals = ['Unit of Measures', 'Warehouses', 'Locations']
    const isInventoryAdmin = companyRecord?.status === 'admin' || companyRecord?.access === 'admin'
    // 'all' is the permission that stands for every other one. It was not
    // counted here, so a user holding it saw Delete in the settings menu
    // but not Import.
    const hasAllPermissions = !!companyRecord?.permissions?.includes('all')
    const canImport = isInventoryAdmin || hasAllPermissions || companyRecord?.permissions?.includes('imports')
    const canTransfer = isInventoryAdmin || hasAllPermissions || ['internal_transfer', 'stock_transfer', 'transfer_order', 'inventory_transfer'].some((permission) => companyRecord?.permissions?.includes(permission))
    const canPostTransferDirectly = isInventoryAdmin || companyRecord?.permissions?.includes('all') || companyRecord?.permissions?.includes('approve_posttransfer') || canApproveSection('inventory', 'posttransfer');
    // A transfer still waiting is opened by TransactionHistory, on the Overview.
    useOpenApproval('inventory', (approval) => {
        if (!approval.approved && !approval.message) return false
        setClickedLabel('Stock')
    })
    const settingsMenu = {
        Products: [
            { name: 'bill of materials', status: 'always' },
            ...(canImport ? [{ name: 'import record', status: 'other' }] : []),
            { name: 'delete', status: 'other' },
            { name: 'delete', status: 'view' },
        ],
        Adjustments: canImport ? [
            { name: 'import record', status: 'other' },
        ] : [],
        Stock: canTransfer ? [
            { name: 'internal transfer', status: 'other' },
        ] : [],
    }

    const views = {
        'Products': <Products 
            isNewProduct={isNewView === clickedLabel}
            isProductView={isOnView === clickedLabel}
            setIsNewView={setIsNewView} 
            setIsOnView={setIsOnView}
            clickedLabel={clickedLabel}
            isSaveClicked={isSaveValue === 'Products'}
            setIsSaveValue={setIsSaveValue}
            isDeleteClicked={isDeleteValue === 'Products'}
            setIsDeleteValue={setIsDeleteValue}
            isImportClicked={isImportValue === 'Products'}
            setIsImportValue={setIsImportValue}
            isBomClicked={isBomValue === 'Products'}
            setIsBomValue={setIsBomValue}
            productView={productView}
            curProduct={curProduct}
            postingDate={postingDate}
            setPostingDate={setPostingDate}
            setCurProduct={setCurProduct}
            searchQuery={searchQuery}
        />,
        'Adjustments': <Adjustments
            isNewEntry={isNewView === clickedLabel}
            setIsNewView={setIsNewView}
            setIsOnView={setIsOnView}
            clickedLabel={clickedLabel}
            isSaveClicked={isSaveValue === 'Adjustments'}
            setIsSaveValue={setIsSaveValue}
            isDeleteClicked={isDeleteValue === 'Adjustments'}
            setIsDeleteValue={setIsDeleteValue}
            isImportClicked={isImportValue === 'Adjustments'}
            setIsImportValue={setIsImportValue} 
            postingDate={postingDate}
            setPostingDate={setPostingDate} 
            searchQuery={searchQuery}
        />,
        'Stock': <Stock
            isNewEntry={isNewView === clickedLabel}
            isSaveClicked={isSaveValue === 'Stock'}
            setIsSaveValue={setIsSaveValue}
            setIsNewView={setIsNewView}
            setIsOnView={setIsOnView}
            clickedLabel={clickedLabel}
            isTransferClicked={isTransferValue === 'Stock'}
            setIsTransferValue={setIsTransferValue}
            postingDate={postingDate}
            setPostingDate={setPostingDate}
            searchQuery={searchQuery}
        />,
        'Production Orders': <ProductionOrders
            mode='production'
            postingDate={postingDate}
            searchQuery={searchQuery}
        />,
        'Assembly Orders': <ProductionOrders
            mode='assembly'
            postingDate={postingDate}
            searchQuery={searchQuery}
        />,
        'Damage/Loss Notes': <ProductionOrders
            mode='damage'
            postingDate={postingDate}
            searchQuery={searchQuery}
        />,
        'Transaction History': <TransactionHistory />,
        'Overview': <TransactionHistory />,
        'Unit of Measures': <Measures
            setPopModal={setPopModal}
            postingDate={postingDate}
            setPostingDate={setPostingDate}
        />
    }


    useEffect(()=>{
        storePath('inventory')  
        document.title = 'Inventory | Enterprise Compute Central'
    },[storePath])

    useEffect(()=>{
        if (views[clickedLabel] || isNewView){
            setView(
                views[clickedLabel]
            )
        }else{
            setView('')
        }
        setSettingsDrop(false)
        // views is remade on every render, so listing it would rerun this each
        // render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[clickedLabel, isSaveValue, 
        isDeleteValue, isImportValue, isTransferValue, isBomValue,
        isNewView, productView, curProduct
    ])
    
    const handleLabelClick = (e) => {
        const isMenuLabel = e.target.classList.contains('inventoryLabel');
        const isSubMenuLabel = e.target.parentElement?.classList.contains('inventoryDropMenu');
        
        let target = null;
        if (isMenuLabel || isSubMenuLabel) {
            target = e.target;
        } else {
            target = e.target.closest('.inventoryLabelCover')?.querySelector('.inventoryLabel');
        }

        if (!target) return;

        const name = target.getAttribute('name');
        const innerHTML = target.innerHTML;

        if (!isSubMenuLabel && (dropMenu[name]?.length || dropMenu[innerHTML]?.length)) {
            if (!isNewView) {
                setIsNewView(false);
                setIsSaveValue(false);
                setIsImportValue(false);
                setIsDeleteValue(false);
            setIsTransferValue(false);
            setIsBomValue(false);
            setCurProduct(null);
            }
            if (name !== dropLabel) {
                setDropLabel(name);
            } else {
                setDropLabel(null);
            }
        } else {
            setDropLabel(null);
            if (name || innerHTML) {
                const labelToSet = isSubMenuLabel ? innerHTML : (name || innerHTML);
                if (labelToSet !== clickedLabel) {
                    setIsNewView(false);
                    setIsSaveValue(false);
                    setIsImportValue(false);
                    setIsDeleteValue(false);
                    setIsTransferValue(false);
                    setIsBomValue(false);
                    setCurProduct(null);
                }
                
                if (!isSubMenuLabel && (Object.keys(dropMenu).includes(innerHTML) || Object.keys(dropMenu).includes(name))) {
                    setClickedLabel(name || innerHTML);
                    setDropLabel(name || innerHTML);
                } else {
                    if (!popModals.includes(labelToSet)) {
                        setClickedLabel(labelToSet);
                    } else {
                        setPopModal(views[labelToSet]);
                    }
                }
            }
        }
    };




    const handleClickedLabel = () =>{
        setIsNewView(false)
        setIsOnView(false)   
        setIsImportValue(false)
        setIsTransferValue(false)
        setIsBomValue(false)
        setCurProduct(null)
    }

    const handleSaveAction = (e) =>{
        setIsNewView(clickedLabel)
        setIsSaveValue(clickedLabel)
    }

    const handleSettingAction = (e)=>{
        const name = e.target.getAttribute('name')
        if (name === 'delete'){
            if (!isOnView){
                setIsDeleteValue(clickedLabel)
            }else{
                setIsNewView(clickedLabel)
                setIsDeleteValue(clickedLabel)
            }
        }
        if (name === 'import record'){
            // setIsNewView(clickedLabel)
            setIsNewView(false)
            setIsOnView(false)
            setIsBomValue(false)
            setIsImportValue(clickedLabel)
        }
        if (name === 'internal transfer'){
            setIsNewView(false)
            setIsOnView(false)
            setIsBomValue(false)
            setIsTransferValue(clickedLabel)
        }
        if (name === 'bill of materials'){
            setIsImportValue(false)
            setIsTransferValue(false)
            setIsBomValue(clickedLabel)
        }
        setSettingsDrop(false)
    }

    const shouldShowSettingsAction = (menu) => {
        if (!menu) return false
        if (menu.status === 'always') return true
        if (isOnView) return menu.status === 'view'
        return menu.status === 'other'
    }

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin:       0.1,
            filename:     `INVENTORY RECORD REPORT`,
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, {}, 'Inventory Record Report', () => html2pdf().set(options).from(element).save());
    };
    return (
        <>
            <div className='inventory'>
                {popModal && popModal}
                <div className='inventoryTop'>
                    <div className='inv-top1' onClick={(e)=>{handleLabelClick(e)}}>                        
                        {Object.keys(dropMenu).map((mainMenu, mainId)=>{
                            return (
                                <div key={mainId} className='inventoryLabelCover'>
                                    <label className={'inventoryLabel' + ((clickedLabel === mainMenu || dropLabel === mainMenu || (dropMenu[mainMenu].includes(clickedLabel))) ? ' inventoryLabelClicked': '')} name={mainMenu}>{mainMenu}</label>
                                    {((dropLabel === mainMenu) && dropMenu[dropLabel]?.length!==0) && <div className='inventoryDropMenu'>
                                        {dropMenu[dropLabel]?.map((menu, id)=>{
                                            if (menu === 'Adjustments'){
                                                return (                                                
                                                    (
                                                        companyRecord?.permissions.includes('adjustments') || 
                                                        companyRecord?.status === 'admin'
                                                    ) && <label key={id} name={mainMenu}>{menu}</label>
                                                )
                                            }else{
                                                return (
                                                    <label key={id} name={mainMenu}>{menu}</label>
                                                )
                                            }
                                        })}
                                    </div>}
                                </div>
                            )
                        })}
                    </div>
                    {['Products', 'Adjustments', 'Stock', 'Production Orders', 'Assembly Orders', 'Damage/Loss Notes'].includes(clickedLabel) && <div className='inv-top2'>
                        <div 
                            className='new'                             
                        >
                            {['Products', 'Adjustments', 'Stock'].includes(clickedLabel) && !isNewView && <button onClick={()=>{
                                if (clickedLabel === 'Stock'){
                                    setClickedLabel('Products')
                                    setIsNewView('Products')
                                }else{
                                    setIsNewView(clickedLabel)
                                }
                                setIsOnView(false)
                                setIsImportValue(false)
                                setIsTransferValue(false)
                                setIsBomValue(false)
                            }}>New</button>}

                            {['Products', 'Adjustments', 'Stock', 'Production Orders', 'Assembly Orders', 'Damage/Loss Notes'].includes(clickedLabel) && (
                                <div className='inventory-search-box'>
                                    <input 
                                        type='text' 
                                        placeholder='Search ID or Name...' 
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className='inv-search-input'
                                    />
                                </div>
                            )}

                            {isTransferValue && <button onClick={()=>{
                                setIsSaveValue('Stock')
                            }}>{canPostTransferDirectly ? 'Post Transfer' : 'Request Approval'}</button>}

                            <label>
                                {isNewView && '/ '}
                                <span 
                                    style={{cursor:(!isNewView) ? ((isImportValue || isTransferValue) ? 'pointer':'') : 'pointer'}} 
                                    onClick={()=>{handleClickedLabel()}} 
                                    name={clickedLabel}
                                >
                                    {clickedLabel}
                                </span>           
                                <div style={{display: 'flex'}}>                                                                                                
                                    {<div className='pr-settings'>                                            
                                            {(!isImportValue && !isTransferValue)  && 
                                                <IoIosSettings 
                                                    className='pr-icon' 
                                                    title='More'
                                                    onClick={()=>{                                                    
                                                        setSettingsDrop(!settingsDrop)
                                                    }}
                                                />
                                            }                              
                                            {settingsDrop && 
                                                <div className='settingsDrop' onClick={handleSettingAction}>
                                                    {settingsMenu[clickedLabel]?.map((menu, id)=>{
                                                        return shouldShowSettingsAction(menu) ? <span key={id} name={menu.name}>{menu.name}</span> : null
                                                    })}
                                                </div>
                                            }
                                    </div>}  
                                    {isNewView && 
                                        <FaCloudArrowUp 
                                            title='Save Record'
                                            name={clickedLabel}
                                            onClick={handleSaveAction} 
                                            className='pr-icon'
                                        />
                                    }
                                    
                                </div>                       
                            </label>
                            {(isNewView || isTransferValue || ['Production Orders', 'Assembly Orders', 'Damage/Loss Notes'].includes(clickedLabel)) &&<div className='inpcov invdate'>
                                <input 
                                    className='forminp'
                                    name='postingDate'
                                    type='date'
                                    placeholder='Posting Date'
                                    value={postingDate}
                                    onChange={(e)=>{
                                        setPostingDate(e.target.value)
                                    }}
                                />
                            </div>}
                        </div>
                        <div className='search'></div>
                        <div className='filter'>
                            {companyRecord.status==='admin' && <div
                                className='slprwh-print'
                                onClick={()=>{
                                    printToPDF()
                                }}
                            >Print Page Details</div>}
                            {['Products'].includes(clickedLabel) && curProduct &&
                                <div className='filterIndex'>
                                    {[''].map((args, ind)=>{
                                        var currentIndex = 0
                                        products.forEach((product, index)=>{
                                            if (product.i_d === curProduct.i_d){
                                                currentIndex = index
                                            }
                                        })
                                        return (`${currentIndex + 1} / ${products.length}`)
                                    })}
                                </div>
                            }
                            {['Products'].includes(clickedLabel) && 
                                <div 
                                    className='filterArrow'
                                    onClick={(e)=>{
                                        const name = e.target.getAttribute('name')
                                        var currentIndex = 0
                                        products.forEach((product, index)=>{
                                            if (product.i_d === curProduct.i_d){
                                                currentIndex = index
                                            }
                                        })
                                        if (name === 'back'){
                                            if (curProduct){
                                                if (currentIndex > 0){
                                                    setCurProduct(products[currentIndex-1])
                                                }
                                            }
                                        }else if (name === 'forward'){
                                            if (curProduct){
                                                if (currentIndex < products.length-1){
                                                    setCurProduct(products[currentIndex+1])
                                                }
                                            }
                                        }
                                    }}
                                >   
                                    <MdArrowBackIosNew name='back' className={'filterArrowIcon'}/>
                                    <MdArrowForwardIos name='forward' className={'filterArrowIcon'}/>
                                </div>
                            }
                            {['Products'].includes(clickedLabel) && !isNewView && 
                            <div 
                                className='filterViewMode'
                                onClick={(e)=>{
                                    const name = e.target.getAttribute('name')
                                    if (name){
                                        setProductView(name)
                                    }
                                }}
                            >                                
                                <div name='card' className={'filterViewIcon' + (productView === 'card' ? ' viewActive' : '')}>
                                    <PiCards name='card'/>
                                </div>
                                <div name='list' className={'filterViewIcon' + (productView === 'list' ? ' viewActive' : '')}>                                    
                                    <FaThList name='list'/>
                                </div>
                            </div>}
                        </div>
                    </div>}
                </div>
                <div className='inventoryView' ref={targetRef}>
                    <p data-report-address style={{ display: 'none', margin: '0 0 6px', fontSize: 12 }} />
                    {centralCompany?.logoUrl && <img src={centralCompany.logoUrl} alt="" style={{ maxWidth: 60, maxHeight: 60, objectFit: 'contain', display: 'block', marginBottom: 6 }} crossOrigin="anonymous" />}
                    {view}
                </div>
            </div>
        </>
    )
}

export default Inventory
