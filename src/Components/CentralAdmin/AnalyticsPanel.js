/* ============================================================================
   Central admin: public-site analytics.
   ----------------------------------------------------------------------------
   Reads the aggregates from /central-admin/analytics/summary and shows them.
   No computation here beyond formatting, so the numbers on screen and the
   numbers in the API are the same numbers.

   The definitions are printed on the page rather than left implicit. Every
   analytics product means something slightly different by "bounce" and by
   "time on page", and a dashboard whose terms are undefined gets misread.
   ========================================================================= */

import { useState, useEffect, useCallback } from 'react'
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, Tooltip, CartesianGrid, Cell, Legend,
} from 'recharts'
import { MdRefresh } from 'react-icons/md'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, Stat } from '../Shared/ui/kit'

const WINDOWS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
]

// Brand greens, darkest for the largest share. Devices are a fixed set, so
// each one keeps its colour whatever the order of the bars.
const DEVICE_COLOURS = { Desktop: '#173829', Phone: '#2b6a4b', Tablet: '#7fae95' }
const TIP = { fontSize: 12, borderRadius: 6, border: '1px solid #e3e9e5' }

const duration = (ms) => {
  if (!ms) return '0s'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`
}

const shortDay = (iso) => {
  if (!iso) return ''
  const parts = iso.split('-')
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : iso
}

const AnalyticsPanel = ({ requestAdmin, setNotice }) => {
  const [data, setData] = useState(null)
  const [days, setDays] = useState(30)
  const [scope, setScope] = useState('all')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const response = await requestAdmin('GET', `central-admin/analytics/summary?days=${days}&scope=${scope}`)
      if (!response.ok) throw new Error(response.error || 'Could not load analytics.')
      setData(response)
      setFailed(false)
    } catch (error) {
      setFailed(true)
      setNotice('error', error.message)
    } finally {
      setBusy(false)
    }
  }, [requestAdmin, setNotice, days, scope])

  useEffect(() => { load() }, [load])

  const totals = (data && data.totals) || {}
  const daily = (data && data.daily) || []
  const topPages = (data && data.topPages) || []
  const referrers = (data && data.referrers) || []
  const devices = (data && data.devices) || []
  const nothingYet = !busy && data && !totals.views
  const firstLoad = busy && !data

  return (
    <div className="cax-stack">
      <Card>
        <div className="cax-filters cax-filters-row">
          <Field label="Period">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {WINDOWS.map((option) => <option key={option.days} value={option.days}>Last {option.label}</option>)}
            </select>
          </Field>
          <Field label="Pages">
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="all">All pages</option>
              <option value="blog">Blog only</option>
            </select>
          </Field>
          <div className="cax-filters-button">
            <Button onClick={load} disabled={busy}><MdRefresh aria-hidden="true" /> {busy ? 'Loading...' : 'Refresh figures'}</Button>
          </div>
        </div>
      </Card>

      {failed && !data ? <LoadFailed onRetry={load}>Site analytics could not be loaded.</LoadFailed> : null}

      {nothingYet && (
        <Notice tone="plain" title="No page views in this period yet">
          Collection starts the first time someone opens a public page after this release is deployed.
          Visitors whose browser sends Do Not Track are deliberately not counted.
        </Notice>
      )}

      <div className="cax-stats">
        <Stat loading={firstLoad} label="Page views" value={(totals.views || 0).toLocaleString()} />
        <Stat loading={firstLoad} label="Visitors" value={(totals.visitors || 0).toLocaleString()} note="Distinct browsers" />
        <Stat loading={firstLoad} label="Sessions" value={(totals.sessions || 0).toLocaleString()} />
        <Stat loading={firstLoad} label="Median time on page" value={duration(totals.medianTimeMs)} note="Visible time only" />
        <Stat loading={firstLoad} label="Pages per session" value={totals.pagesPerSession || 0} />
        <Stat loading={firstLoad} label="Single-page sessions" value={`${totals.bounceRate || 0}%`} note="Opened one page and left" />
      </div>

      <Card title="Views and visitors per day">
        {firstLoad ? <Loading label="Loading chart" rows={5} /> : (
          <div className="cax-chart is-tall">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <defs>
                  <linearGradient id="canaViews" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2b6a4b" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#2b6a4b" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#eef2ef" vertical={false} />
                <XAxis dataKey="day" tickFormatter={shortDay} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={18} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip labelFormatter={shortDay} contentStyle={TIP} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                <Area type="monotone" dataKey="views" stroke="#2b6a4b" strokeWidth={2} fill="url(#canaViews)" name="Views" />
                <Area type="monotone" dataKey="visitors" stroke="#b08a2e" strokeWidth={2} fill="none" name="Visitors" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <div className="cax-two">
        <Card title="Where visitors came from">
          {firstLoad ? <Loading label="Loading referrers" rows={4} />
            : referrers.length === 0 ? (
              <Empty title="Nothing recorded yet">Direct visits and visits from a browser that hides the referrer do not appear here.</Empty>
            ) : (
              <div className="cax-chart is-short">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={referrers} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 8 }}>
                    <XAxis type="number" hide allowDecimals={false} />
                    <YAxis type="category" dataKey="referrer" width={150} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={TIP} />
                    <Bar dataKey="views" fill="#2b6a4b" radius={[0, 4, 4, 0]} name="Views" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
        </Card>

        <Card title="Device">
          {firstLoad ? <Loading label="Loading devices" rows={4} />
            : devices.length === 0 ? <Empty title="Nothing recorded yet" />
              : (
                <div className="cax-chart is-short">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={devices} margin={{ top: 4, right: 8, bottom: 0, left: -18 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eef2ef" vertical={false} />
                      <XAxis dataKey="device" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={TIP} />
                      <Bar dataKey="views" radius={[4, 4, 0, 0]} name="Views">
                        {devices.map((entry) => (
                          <Cell key={entry.device} fill={DEVICE_COLOURS[entry.device] || '#2b6a4b'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
        </Card>
      </div>

      <Card title="Most read pages" flush>
        {firstLoad ? <Loading label="Loading pages" rows={5} />
          : topPages.length === 0 ? <Empty title="Nothing recorded yet" />
            : (
              <Paged rows={topPages} label="pages" size={20} sizes={[50]} resetKey={`${days}|${scope}`}>{(page) => (
                <table className="ux-table">
                  <thead><tr><th>Page</th><th>Address</th><th className="is-number">Views</th><th className="is-number">Visitors</th><th className="is-number">Median time</th><th>Read depth</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row.path}>
                        <td data-label="Page">{row.title || row.path}</td>
                        <td data-label="Address">{row.path}</td>
                        <td data-label="Views" className="is-number">{row.views.toLocaleString()}</td>
                        <td data-label="Visitors" className="is-number">{row.visitors.toLocaleString()}</td>
                        <td data-label="Median time" className="is-number">{duration(row.medianTimeMs)}</td>
                        <td data-label="Read depth">
                          <span className="cax-depth" aria-hidden="true"><i style={{ width: `${row.avgScroll || 0}%` }} /></span>
                          <span className="cax-depth-value">{row.avgScroll || 0}%</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card title="What these figures mean">
        <dl className="cax-defs">
          <dt>Visitors</dt>
          <dd>Distinct browsers, counted by a random id that browser stored for itself. Not people, and not accounts.</dd>
          <dt>Median time on page</dt>
          <dd>The middle value of time the tab was actually visible. A mean would be dragged upwards by tabs left open and forgotten.</dd>
          <dt>Read depth</dt>
          <dd>How far down the page the reader reached, averaged. On a long article this separates opening it from reading it.</dd>
          <dt>Single-page sessions</dt>
          <dd>Sessions where exactly one page was opened. High is not automatically bad: someone who read one article fully and left got what they came for.</dd>
          <dt>Not counted</dt>
          <dd>Visitors whose browser sends Do Not Track, and anyone whose browser blocks local storage. The figures are a floor, not a census.</dd>
        </dl>
      </Card>
    </div>
  )
}

export default AnalyticsPanel
