import { INDUSTRIES, INDUSTRY_GROUPS } from '../LandingPage/content/industries'
import { Field } from './ui/kit'

// One list of industries for signup, the desktop setup, Settings and
// Central Admin. The keys are the industry pages' slugs, which the server
// checks against its own list (wageserver Billing/industryProfiles.js); the
// server test holds the two together. An empty value is "Something else",
// stored as nothing, which is how every workspace before industries looks.
export const industryName = (key) => INDUSTRIES.find((entry) => entry.slug === key)?.name || 'Something else'

const IndustrySelect = ({ value, onChange, name = 'industry', label = 'What does the business do?', hint, disabled }) => (
    <Field label={label} hint={hint}>
        <select name={name} value={value || ''} disabled={disabled} onChange={(event) => onChange(event.target.value, event)}>
            <option value=''>Something else</option>
            {INDUSTRY_GROUPS.map((group) => (
                <optgroup key={group.key} label={group.name}>
                    {INDUSTRIES.filter((entry) => entry.group === group.key).map((entry) => (
                        <option key={entry.slug} value={entry.slug}>{entry.name}</option>
                    ))}
                </optgroup>
            ))}
        </select>
    </Field>
)

export default IndustrySelect
