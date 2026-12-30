import { Button, Card, Field, Loading, LoadFailed, Picture, SectionHead, Tag } from '../Shared/ui/kit'
import ReportAddresses from './ReportAddresses'
import IndustryCard from './IndustryCard'

const DETAILS = [['name', 'Company Name'], ['email', 'Email'], ['phone', 'Phone'], ['address', 'Address'], ['city', 'City'], ['state', 'State'], ['country', 'Country']]
const IMAGES = [['logo', 'Company Logo', 'logoUrl'], ['signature', 'Management Signature', 'signatureUrl']]

const Fact = ({ label, children }) => <div className='settings-fact'><dt>{label}</dt><dd>{children}</dd></div>
const Pause = ({ on }) => (on ? <Tag tone='warn'>On</Tag> : <Tag>Off</Tag>)

const CompanyProfile = ({ profile, loadState, onRetry, pictures, onField, onFile, onSave, onAddresses }) => (
    <>
        <SectionHead
            sticky
            title='Company Profile'
            description='These details print on receipts, invoices and reports.'
            actions={<Button variant='primary' onClick={onSave} disabled={loadState !== 'ready'}>Save Company Profile</Button>}
        />
        {/* Nothing can be typed or saved until the stored profile is in the form. */}
        {loadState === 'loading' ? <Card><Loading label='Loading the company profile' rows={5} /></Card> : null}
        {loadState === 'failed' ? <Card><LoadFailed onRetry={onRetry}>The company profile could not be loaded.</LoadFailed></Card> : null}
        {loadState === 'ready' ? <>
        <Card title='Company details'>
            <div className='ux-grid'>
                {DETAILS.map(([name, label]) => (
                    <Field key={name} label={label}><input name={name} value={profile?.[name] || ''} onChange={onField} /></Field>
                ))}
            </div>
        </Card>
        <Card title='Logo and signature' description='JPG, PNG, GIF or WebP. Each image is saved as soon as it has uploaded.'>
            <div className='ux-grid'>
                {IMAGES.map(([kind, label, url]) => (
                    <div key={kind} className='settings-image'>
                        <Picture
                            src={pictures[kind]?.src || profile?.[url]}
                            alt={label}
                            empty={`No ${kind} uploaded yet`}
                            note={pictures[kind]?.note}
                        />
                        <Field label={label}>
                            <input type='file' accept='image/*' disabled={!!pictures[kind]?.busy} onChange={(event) => onFile(event, kind)} />
                        </Field>
                    </div>
                ))}
            </div>
        </Card>
        <Card title='Workspace and subscription' description='Set by Enterprise Compute. Shown here for reference.'>
            <dl className='settings-facts'>
                <Fact label='Subdomain'>{profile?.subdomain || '-'}</Fact>
                <Fact label='Database'>{profile?.db || '-'}</Fact>
                <Fact label='Pause DB'><Pause on={!!profile?.pauseDB} /></Fact>
                <Fact label='Manual Pause'><Pause on={!!profile?.manualPauseDB} /></Fact>
                <Fact label='Subscription Status'>{profile?.subscriptionStatus || '-'}</Fact>
                <Fact label='Plan Name'>{profile?.subscriptionPlanName || '-'}</Fact>
                <Fact label='Reference'>{profile?.subscriptionReference || '-'}</Fact>
            </dl>
        </Card>
        <IndustryCard guide={profile?.industryGuide} />
        {/* Kept in the same state as the form above, because Save Company Profile writes the whole document back. */}
        {profile && <ReportAddresses saved={profile.reportAddresses} onSaved={onAddresses} />}
        </> : null}
    </>
)

export default CompanyProfile
