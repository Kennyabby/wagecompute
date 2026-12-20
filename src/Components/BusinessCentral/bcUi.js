import { Stat } from '../Shared/ui/kit'

// The pages here were written against the older stat card. These keep their
// props and draw the kit's tile, so every figure row looks like the other
// modules without touching each page's logic.
const TONES = { success: 'good', error: 'bad' }

export const StatCard = ({ label, value, description, tone }) => (
    <Stat label={label} value={value} note={description} tone={TONES[tone] || ''} />
)

// The kit's row holds four tiles. Pages here show up to six figures in a row,
// so the row reflows by width instead, with the smallest a tile may get.
export const StatCardGrid = ({ children, min = 200, className = '' }) => (
    <div className={`ux-stats bc-stats ${className}`} style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
        {children}
    </div>
)
