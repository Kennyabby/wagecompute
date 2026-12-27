/* ============================================================================
   Central admin: blog authoring and theming.
   ----------------------------------------------------------------------------
   Its own component rather than another branch inside CentralAdminApp, which
   is already long enough that adding a few hundred lines of editor to it would
   make the whole file harder to work in.

   The editor writes the same block schema the public page renders, so what is
   composed here is what appears. Block bodies are plain text fields: the list,
   table and step types take one item per line, which is a far smaller thing to
   learn than a rich text editor and avoids the usual problem of pasted markup
   carrying styling into the page.

   The server validates everything again on receipt. Nothing in this file is a
   security control; it is a convenience so the operator finds out about a
   problem before saving rather than after.
   ========================================================================= */

import { useState, useEffect, useCallback } from 'react'
import { PILLARS } from '../LandingPage/content/blog/pillars'
import { AUTHORS } from '../LandingPage/content/blog/authors'
import { SOURCES } from '../LandingPage/content/blog/sources'
import { imageNames } from '../LandingPage/ds/landingImages'
import { confirmAction } from '../../Resources/confirmAction'
import { Button, Card, Check, Empty, Field, Loading, Notice, Paged, PickMany, SlideOver, Tabs, Tag } from '../Shared/ui/kit'

const BLOCK_LABELS = {
  p: 'Paragraph',
  h2: 'Heading',
  h3: 'Sub-heading',
  ul: 'Bulleted list',
  ol: 'Numbered list',
  quote: 'Quotation',
  pull: 'Pull quote',
  image: 'Image',
  callout: 'Callout box',
  table: 'Table',
  takeaways: 'Takeaways box',
  steps: 'Numbered steps',
  note: 'Small note',
  divider: 'Divider',
  aside: 'Product note',
}

const emptyPost = () => ({
  slug: '',
  title: '',
  pillar: 'numbers',
  excerpt: '',
  image: 'businessOffice',
  date: new Date().toISOString().slice(0, 10),
  author: 'editorial',
  featured: false,
  references: [],
  status: 'draft',
  body: [{ t: 'p', text: '' }],
})

/* ---- text <-> structure helpers for the list-shaped blocks ------------- */

const linesToItems = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean)
const itemsToLines = (items = []) => items.map((i) => (typeof i === 'string' ? i : '')).join('\n')

const linesToSteps = (text) =>
  linesToItems(text).map((line) => {
    const split = line.indexOf('::')
    return split === -1
      ? { title: line, text: '' }
      : { title: line.slice(0, split).trim(), text: line.slice(split + 2).trim() }
  })
const stepsToLines = (items = []) =>
  items.map((s) => (s && s.title ? `${s.title} :: ${s.text || ''}` : '')).join('\n')

const linesToRows = (text) => linesToItems(text).map((line) => line.split('|').map((c) => c.trim()))
const rowsToLines = (rows = []) => rows.map((row) => row.join(' | ')).join('\n')

const BlockEditor = ({ block, onChange }) => {
  const set = (patch) => onChange({ ...block, ...patch })

  switch (block.t) {
    case 'divider':
      return <p className="ux-note">A horizontal rule. Nothing to configure.</p>

    case 'image':
      return (
        <div className="cax-filters">
          <Field label="Image">
            <select value={block.name || ''} onChange={(e) => set({ name: e.target.value })}>
              {imageNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </Field>
          <Field label="Caption" wide>
            <input value={block.caption || ''} onChange={(e) => set({ caption: e.target.value })} />
          </Field>
        </div>
      )

    case 'callout':
      return (
        <div className="cax-filters">
          <Field label="Tone">
            <select value={block.tone || 'info'} onChange={(e) => set({ tone: e.target.value })}>
              <option value="info">Info</option>
              <option value="warn">Warning</option>
              <option value="idea">Idea</option>
            </select>
          </Field>
          <Field label="Title" wide>
            <input value={block.title || ''} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Text" wide>
            <textarea rows={3} value={block.text || ''} onChange={(e) => set({ text: e.target.value })} />
          </Field>
        </div>
      )

    case 'aside':
      return (
        <div className="cax-filters">
          <Field label="Title">
            <input value={block.title || ''} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Links to (internal path)">
            <input value={block.to || ''} onChange={(e) => set({ to: e.target.value })} placeholder="/products/pos" />
          </Field>
          <Field label="Text" wide hint="Rendered as a clearly labelled product note, separate from the article.">
            <textarea rows={3} value={block.text || ''} onChange={(e) => set({ text: e.target.value })} />
          </Field>
        </div>
      )

    case 'ul':
    case 'ol':
    case 'takeaways':
      return (
        <Field label="Items" hint="One item per line.">
          <textarea
            rows={5}
            value={itemsToLines(block.items)}
            onChange={(e) => set({ items: linesToItems(e.target.value) })}
          />
        </Field>
      )

    case 'steps':
      return (
        <Field label="Steps" hint="One step per line, as Title :: description.">
          <textarea
            rows={5}
            value={stepsToLines(block.items)}
            onChange={(e) => set({ items: linesToSteps(e.target.value) })}
          />
        </Field>
      )

    case 'table':
      return (
        <div className="cax-stack">
          <Field label="Header row">
            <input
              value={(block.head || []).join(' | ')}
              onChange={(e) => set({ head: e.target.value.split('|').map((c) => c.trim()) })}
              placeholder="Column one | Column two"
            />
          </Field>
          <Field label="Rows" hint="One row per line, cells separated by a vertical bar.">
            <textarea
              rows={5}
              value={rowsToLines(block.rows)}
              onChange={(e) => set({ rows: linesToRows(e.target.value) })}
            />
          </Field>
        </div>
      )

    case 'quote':
      return (
        <div className="cax-stack">
          <Field label="Quotation">
            <textarea rows={3} value={block.text || ''} onChange={(e) => set({ text: e.target.value })} />
          </Field>
          <Field label="Attribution">
            <input value={block.cite || ''} onChange={(e) => set({ cite: e.target.value })} />
          </Field>
        </div>
      )

    default:
      return (
        <Field label="Text">
          <textarea
            rows={block.t === 'p' ? 5 : 2}
            value={block.text || ''}
            onChange={(e) => set({ text: e.target.value })}
          />
        </Field>
      )
  }
}

const BlogAdminPanel = ({ requestAdmin, setNotice }) => {
  const [posts, setPosts] = useState([])
  const [draft, setDraft] = useState(null)
  // The address the open post was saved under. Publish, unpublish and
  // delete act on the saved post, so they use this even while the address
  // field is being edited. Empty for a post not saved yet.
  const [savedSlug, setSavedSlug] = useState('')
  const [theme, setTheme] = useState({})
  const [options, setOptions] = useState({})
  const [flags, setFlags] = useState([])
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [view, setView] = useState('posts')

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const [postsResponse, themeResponse] = await Promise.all([
        requestAdmin('GET', 'central-admin/blog/posts'),
        requestAdmin('GET', 'central-admin/blog/theme'),
      ])
      if (postsResponse.ok) setPosts(postsResponse.posts || [])
      if (themeResponse.ok) {
        setTheme(themeResponse.theme || {})
        setOptions(themeResponse.options || {})
        setFlags(themeResponse.flags || [])
      }
    } catch (error) {
      setNotice('error', 'Could not load the blog.')
    } finally {
      setBusy(false)
      setLoaded(true)
    }
  }, [requestAdmin, setNotice])

  useEffect(() => { load() }, [load])

  const openPost = (post) => {
    setDraft(post ? { ...emptyPost(), ...post } : emptyPost())
    setSavedSlug(post ? post.slug : '')
  }
  const closePost = () => { setDraft(null); setSavedSlug('') }

  const savePost = async () => {
    if (!draft) return
    setBusy(true)
    const response = await requestAdmin('POST', 'central-admin/blog/posts', { post: draft })
    setBusy(false)
    if (!response.ok) { setNotice('error', response.error || 'Could not save.'); return }
    setNotice('success', `Saved "${draft.title}".`)
    closePost()
    load()
  }

  const setStatus = async (slug, status) => {
    const response = await requestAdmin('POST', `central-admin/blog/posts/${slug}/status`, { status })
    if (!response.ok) { setNotice('error', response.error || 'Could not change status.'); return false }
    setNotice('success', status === 'published' ? 'Published.' : 'Moved to draft.')
    load()
    return true
  }

  const removePost = async (slug) => {
    if (!await confirmAction(`Permanently delete "${slug}"? This cannot be undone.`)) return false
    const response = await requestAdmin('DELETE', `central-admin/blog/posts/${slug}`)
    if (!response.ok) { setNotice('error', response.error || 'Could not delete.'); return false }
    setNotice('success', 'Deleted.')
    load()
    return true
  }

  const saveTheme = async () => {
    setBusy(true)
    const response = await requestAdmin('POST', 'central-admin/blog/theme', { theme })
    setBusy(false)
    if (!response.ok) { setNotice('error', response.error || 'Could not save the theme.'); return }
    setNotice('success', 'Appearance saved. The public blog picks it up within five minutes.')
  }

  /* ---- block manipulation ---- */
  const updateBlock = (index, next) => {
    const body = [...draft.body]
    body[index] = next
    setDraft({ ...draft, body })
  }
  const addBlock = (type) => setDraft({ ...draft, body: [...draft.body, { t: type }] })
  const removeBlock = (index) =>
    setDraft({ ...draft, body: draft.body.filter((_, i) => i !== index) })
  const moveBlock = (index, delta) => {
    const target = index + delta
    if (target < 0 || target >= draft.body.length) return
    const body = [...draft.body]
    const [item] = body.splice(index, 1)
    body.splice(target, 0, item)
    setDraft({ ...draft, body })
  }

  const saved = savedSlug ? posts.find((p) => p.slug === savedSlug) : null

  return (
    <div className="cax-stack">
      <Tabs
        label="Blog sections"
        items={[{ key: 'posts', label: 'Posts' }, { key: 'theme', label: 'Appearance' }]}
        value={view}
        onChange={setView}
      />

      {view === 'posts' && (
        <Card
          title="Posts"
          description="Posts written here are added to the blog alongside the set that ships with the site. A post with the same address as one of those replaces it. An empty list means the blog runs on the content shipped with the build, which is the intended fallback."
          flush
          actions={(
            <>
              <Button small onClick={load} disabled={busy}>{busy ? 'Loading...' : 'Refresh posts'}</Button>
              <Button small variant="primary" onClick={() => openPost(null)}>New post</Button>
            </>
          )}
        >
          {!loaded ? <Loading label="Loading posts" rows={4} />
            : !posts.length ? <Empty title="Nothing written here yet">Use New post to write the first one.</Empty>
              : (
                <Paged rows={posts} label="posts" size={20} sizes={[50]} keepAs="ca-blog-posts">{(page) => (
                  <table className="ux-table">
                    <thead><tr><th>Title</th><th>Address</th><th>Topic</th><th>Date</th><th>Status</th><th>Can lead</th></tr></thead>
                    <tbody>
                      {page.map((post) => (
                        <tr key={post.slug} className={savedSlug === post.slug ? 'is-selected' : ''}>
                          <td data-label="Title"><button type="button" className="ux-row-button" onClick={() => openPost(post)}>{post.title || post.slug}</button></td>
                          <td data-label="Address">{post.slug}</td>
                          <td data-label="Topic">{post.pillar}</td>
                          <td data-label="Date">{post.date}</td>
                          <td data-label="Status"><Tag tone={post.status === 'published' ? 'good' : ''}>{post.status}</Tag></td>
                          <td data-label="Can lead">{post.featured ? 'Yes' : 'No'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}</Paged>
              )}
        </Card>
      )}

      {draft ? (
        <SlideOver
          wide
          className="cax-overlay"
          title={savedSlug ? `Edit ${saved?.title || savedSlug}` : 'New post'}
          subtitle={savedSlug ? `/${savedSlug}` : 'Not saved yet'}
          onClose={closePost}
          footer={(
            <>
              <Button variant="primary" onClick={savePost} disabled={busy}>{busy ? 'Saving...' : 'Save post'}</Button>
              <Button onClick={closePost}>Close without saving</Button>
            </>
          )}
        >
          <div className="cax-stack">
            {saved ? (
              <Notice
                tone="plain"
                title={`This post is ${saved.status === 'published' ? 'published' : 'a draft'}`}
                action={(
                  <div className="cax-form-actions cax-inline-actions">
                    <Button small onClick={async () => {
                      const next = saved.status === 'published' ? 'draft' : 'published'
                      if (await setStatus(saved.slug, next)) setDraft((d) => ({ ...d, status: next }))
                    }}>
                      {saved.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button small variant="danger" onClick={async () => { if (await removePost(saved.slug)) closePost() }}>Delete post</Button>
                  </div>
                )}
              >
                Publishing and deleting act on the saved post. Save first if you changed anything.
              </Notice>
            ) : null}

            <fieldset className="cax-group">
              <legend>Post details</legend>
              <div className="cax-filters">
                <Field label="Title" wide>
                  <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                </Field>
                <Field label="Address" hint="Lowercase letters and hyphens." wide>
                  <input value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="margin-is-not-markup" />
                </Field>
                <Field label="Standfirst" wide>
                  <textarea rows={2} value={draft.excerpt} onChange={(e) => setDraft({ ...draft, excerpt: e.target.value })} />
                </Field>
                <Field label="Topic">
                  <select value={draft.pillar} onChange={(e) => setDraft({ ...draft, pillar: e.target.value })}>
                    {PILLARS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </select>
                </Field>
                <Field label="Byline">
                  <select value={draft.author} onChange={(e) => setDraft({ ...draft, author: e.target.value })}>
                    {Object.values(AUTHORS).map((a) => <option key={a.key} value={a.key}>{a.role}</option>)}
                  </select>
                </Field>
                <Field label="Date">
                  <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
                </Field>
                <Field label="Lead image">
                  <select value={draft.image} onChange={(e) => setDraft({ ...draft, image: e.target.value })}>
                    {imageNames.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </Field>
                <Field label="Status">
                  <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                  </select>
                </Field>
                <PickMany
                  label="Sources cited"
                  all="None"
                  options={Object.values(SOURCES).map((s) => [s.id, s.title])}
                  value={draft.references || []}
                  onChange={(references) => setDraft({ ...draft, references })}
                />
              </div>
              <div className="cax-stack cax-top">
                <Check label="Can lead the blog index" checked={!!draft.featured} onChange={(e) => setDraft({ ...draft, featured: e.target.checked })} />
                <p className="ux-note">
                  Cite a source in the text by writing <code>[^sourceId]</code> where the reference belongs.
                  Numbers follow the order sources first appear, and the list at the foot of the article
                  is built from the sources actually used.
                </p>
              </div>
            </fieldset>

            <fieldset className="cax-group">
              <legend>Content</legend>
              <div className="cax-stack">
                {draft.body.map((block, index) => (
                  <div className="cax-block" key={index}>
                    <div className="cax-block-head">
                      <select className="ux-input" aria-label={`Block ${index + 1} type`} value={block.t} onChange={(e) => updateBlock(index, { t: e.target.value })}>
                        {Object.keys(BLOCK_LABELS).map((t) => (
                          <option key={t} value={t}>{BLOCK_LABELS[t]}</option>
                        ))}
                      </select>
                      <div className="cax-inline-actions">
                        <Button small variant="quiet" onClick={() => moveBlock(index, -1)} disabled={index === 0}>Move up</Button>
                        <Button small variant="quiet" onClick={() => moveBlock(index, 1)} disabled={index === draft.body.length - 1}>Move down</Button>
                        <Button small variant="danger" onClick={() => removeBlock(index)}>Remove block</Button>
                      </div>
                    </div>
                    <BlockEditor block={block} onChange={(next) => updateBlock(index, next)} />
                  </div>
                ))}
                <div className="cax-add-blocks">
                  <span className="ux-note">Add a block:</span>
                  {Object.keys(BLOCK_LABELS).map((t) => (
                    <Button key={t} small onClick={() => addBlock(t)}>{BLOCK_LABELS[t]}</Button>
                  ))}
                </div>
              </div>
            </fieldset>
          </div>
        </SlideOver>
      ) : null}

      {view === 'theme' && (
        <Card
          title="Appearance"
          description="These choices drive the public blog. They are a fixed set, so nothing chosen here can break the page or affect the rest of the site."
        >
          {!loaded ? <Loading label="Loading appearance" rows={4} /> : (
            <div className="cax-stack">
              <fieldset className="cax-group">
                <legend>Layout and style</legend>
                <div className="cax-filters">
                  {Object.keys(options).map((key) => (
                    <Field key={key} label={key}>
                      <select
                        value={theme[key] || options[key][0]}
                        onChange={(e) => setTheme({ ...theme, [key]: e.target.value })}
                      >
                        {options[key].map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </Field>
                  ))}
                </div>
              </fieldset>

              <fieldset className="cax-group">
                <legend>Show or hide</legend>
                <div className="cax-checks">
                  {flags.map((flag) => (
                    <Check
                      key={flag}
                      label={flag.replace(/^show/, '')}
                      checked={theme[flag] !== false}
                      onChange={(e) => setTheme({ ...theme, [flag]: e.target.checked })}
                    />
                  ))}
                </div>
              </fieldset>

              <fieldset className="cax-group">
                <legend>Index heading</legend>
                <div className="cax-filters">
                  <Field label="Eyebrow">
                    <input
                      value={(theme.intro && theme.intro.eyebrow) || ''}
                      onChange={(e) => setTheme({ ...theme, intro: { ...theme.intro, eyebrow: e.target.value } })}
                    />
                  </Field>
                  <Field label="Title" wide>
                    <input
                      value={(theme.intro && theme.intro.title) || ''}
                      onChange={(e) => setTheme({ ...theme, intro: { ...theme.intro, title: e.target.value } })}
                    />
                  </Field>
                  <Field label="Standfirst" wide>
                    <textarea
                      rows={2}
                      value={(theme.intro && theme.intro.lede) || ''}
                      onChange={(e) => setTheme({ ...theme, intro: { ...theme.intro, lede: e.target.value } })}
                    />
                  </Field>
                  <Field label="Lead article" hint="Address of the post to pin. Leave empty to use the newest eligible post." wide>
                    <input
                      value={theme.featuredSlug || ''}
                      onChange={(e) => setTheme({ ...theme, featuredSlug: e.target.value })}
                    />
                  </Field>
                </div>
              </fieldset>

              <div className="cax-form-actions">
                <Button variant="primary" onClick={saveTheme} disabled={busy}>
                  {busy ? 'Saving...' : 'Save appearance'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

export default BlogAdminPanel
