/**
 * Architecture page for Kiro Crew: the repositories zoom-in-architecture has
 * mapped, each one's landscape and features, and its zoomable map, framed from
 * the viewer service. Maps are made by the zoom-architect agent (or any
 * map-repo session); this page only reads them.
 */
import { useAppApi, useChatLauncher } from '@kirocrew/app-sdk'
import { Badge, Btn, Card, CardTitle, EmptyState, Input, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { useEffect, useState } from 'react'
import {
  AGENT, API, Config, errorText, framable, MapDetail, MapEntry, MapList, useLoad, viewerLink, ViewerStatus, when,
} from './data'

type View = 'maps' | 'settings'

const MUTED = 'text-muted text-[12px]'

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="text-sm text-danger" role="alert" style={{ whiteSpace: 'pre-wrap' }}>
      {message}
    </p>
  )
}

export default function Architecture() {
  const { openChat } = useChatLauncher()
  const config = useLoad<Config>(`${API}/config`)
  const maps = useLoad<MapList>(`${API}/maps`)
  const [view, setView] = useState<View | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const configured = Boolean(config.data && (config.data.viewer_url || config.data.checkout))
  const current: View = view ?? (config.data && !configured ? 'settings' : 'maps')
  const selected = open ?? maps.data?.maps[0]?.name ?? null

  const refresh = () => {
    config.reload()
    maps.reload()
  }

  return (
    <>
      <PageHeader
        title="Architecture"
        subtitle={config.data?.viewer_url ? `Zoomable maps of your repositories · ${config.data.viewer_url}` : 'Zoomable maps of your repositories'}
        actions={
          <div className="flex gap-2">
            <Btn onClick={() => openChat({ agent: AGENT, message: 'Map the repository at ', autoSend: false })}>Map a repository</Btn>
            <Btn onClick={refresh}>Refresh</Btn>
          </div>
        }
      />
      <div className="px-6 pb-8 overflow-y-auto flex-1 min-h-0">
        <div className="mb-5">
          <SegmentedControl<View>
            segments={[
              { key: 'maps', label: 'Maps' },
              { key: 'settings', label: 'Settings' },
            ]}
            value={current}
            onChange={setView}
            ariaLabel="Architecture section"
            collapse={false}
            wrap
          />
        </div>
        <ErrorLine message={config.error} />
        {current === 'maps' && (
          <Maps
            config={config.data}
            list={maps.data}
            error={maps.error}
            loading={maps.loading}
            selected={selected}
            onSelect={setOpen}
            onViewerUp={maps.reload}
          />
        )}
        {current === 'settings' && (
          <Settings
            config={config.data}
            onSaved={() => {
              refresh()
              setView('maps')
            }}
          />
        )}
      </div>
    </>
  )
}

function Maps(props: {
  config: Config | null
  list: MapList | null
  error: string | null
  loading: boolean
  selected: string | null
  onSelect: (name: string) => void
  onViewerUp: () => void
}) {
  const { config, list, error, loading, selected, onSelect, onViewerUp } = props
  return (
    <div className="grid gap-4">
      {config && <ViewerBar config={config} answers={list?.viewer_answers ?? false} onUp={onViewerUp} />}
      <ErrorLine message={error} />
      {list && list.maps.length === 0 && !loading && (
        <EmptyState
          icon="◎"
          title="No mapped repositories yet"
          subtitle={
            list.source === null
              ? 'Set the viewer URL or the zoom-in-architecture checkout in Settings.'
              : 'Ask the architect to map one: it follows the map-repo skill and publishes to the viewer.'
          }
        />
      )}
      {list && list.maps.length > 0 && (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(200px, 260px) minmax(0, 1fr)', alignItems: 'start' }}>
          <nav className="grid gap-1.5" aria-label="Mapped repositories">
            {list.maps.map((entry) => (
              <MapRow key={entry.name} entry={entry} active={entry.name === selected} onSelect={() => onSelect(entry.name)} />
            ))}
            <span className={MUTED}>
              {list.source === 'viewer' ? 'Listed by the viewer.' : 'Listed from the stored maps; the viewer is not running.'}
            </span>
          </nav>
          {selected && config && <MapView key={selected} name={selected} config={config} viewerAnswers={list.viewer_answers} />}
        </div>
      )}
    </div>
  )
}

function MapRow({ entry, active, onSelect }: { entry: MapEntry; active: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={`text-left rounded-md border px-3 py-2 ${active ? 'border-[var(--accent)] bg-[var(--bg-hover)]' : 'border-border'}`}
    >
      <div className="text-sm font-medium">{entry.title}</div>
      <div className={MUTED}>
        {entry.name}
        {entry.at ? ` · ${when(entry.at)}` : ''}
        {entry.views.includes('requests') ? ' · requests' : ''}
      </div>
    </button>
  )
}

/** Whether the viewer answers, and a way to start it when the page can. */
function ViewerBar({ config, answers, onUp }: { config: Config; answers: boolean; onUp: () => void }) {
  const api = useAppApi()
  const [status, setStatus] = useState<ViewerStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const starting = status?.started === 'starting'

  useEffect(() => {
    if (!starting) return
    const timer = setInterval(() => {
      api
        .get<ViewerStatus>(`${API}/viewer`)
        .then((next) => {
          setStatus(next)
          if (next.viewer_answers) onUp()
        })
        .catch((reason) => setError(errorText(reason)))
    }, 1500)
    return () => clearInterval(timer)
    // Polls only while a start is under way.
  }, [starting])

  if (!config.viewer_url) return null
  if (answers || status?.viewer_answers) {
    return (
      <div className="flex gap-2 items-center flex-wrap">
        <Badge variant="ok">viewer running</Badge>
        <span className={MUTED}>{config.viewer_url}</span>
      </div>
    )
  }
  const start = async () => {
    setError(null)
    try {
      setStatus(await api.post<ViewerStatus>(`${API}/viewer/start`, {}))
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  return (
    <div className="grid gap-2">
      <div className="flex gap-2 items-center flex-wrap">
        <Badge variant={starting ? 'aim' : 'warn'}>{starting ? 'starting the viewer…' : 'viewer not running'}</Badge>
        <span className={MUTED}>{config.viewer_url}</span>
        {config.can_start_viewer && !starting && <Btn onClick={start}>Start viewer</Btn>}
        {!config.can_start_viewer && (
          <span className={MUTED}>Start it with npm run dev in the checkout's spike folder, on that port.</span>
        )}
      </div>
      {status?.started === 'exited' && <ErrorLine message={`The viewer stopped:\n${status.log}`} />}
      <ErrorLine message={error} />
    </div>
  )
}

function MapView({ name, config, viewerAnswers }: { name: string; config: Config; viewerAnswers: boolean }) {
  const { openChat } = useChatLauncher()
  const detail = useLoad<MapDetail>(`${API}/maps/${encodeURIComponent(name)}`)
  const map = detail.data
  const url = config.viewer_url
  const live = Boolean(url && viewerAnswers)
  const ask = () =>
    openChat({
      agent: AGENT,
      message: `Let's look at the ${map?.title ?? name} architecture.\nMap: ${name}`,
      autoSend: false,
    })

  return (
    <div className="grid gap-4 min-w-0">
      <ErrorLine message={detail.error} />
      {map && (
        <>
          <div className="flex gap-3 items-start justify-between flex-wrap">
            <div className="grid gap-1">
              <h2 className="text-lg font-semibold">{map.title}</h2>
              <div className="flex gap-2 flex-wrap">
                {map.published?.commit && (
                  <Badge variant="muted">
                    {map.published.commit.slice(0, 7)}
                    {map.published.dirty ? ' + changes' : ''}
                  </Badge>
                )}
                {map.published?.at && <Badge variant="muted">built {when(map.published.at)}</Badge>}
                <Badge variant="muted">{map.counts.parts} parts</Badge>
                <Badge variant="muted">{map.counts.files} files</Badge>
                <Badge variant="muted">{map.counts.links} links</Badge>
                <Badge variant="muted">{map.counts.features} features</Badge>
              </div>
            </div>
            <div className="flex gap-2">
              <Btn onClick={ask}>Ask the architect</Btn>
              {live && url && (
                <Btn primary onClick={() => window.open(viewerLink(url, name), '_blank', 'noopener,noreferrer')}>
                  Open in viewer
                </Btn>
              )}
            </div>
          </div>
          {live && url && framable(url) ? (
            <iframe
              title={`${map.title}: zoomable architecture map`}
              src={viewerLink(url, name)}
              className="w-full rounded-md border border-border"
              style={{ height: '68vh', minHeight: 420, background: 'var(--bg)' }}
            />
          ) : (
            <Card>
              <p className="text-sm text-muted">
                {live
                  ? 'This viewer is not on this machine, so the dashboard cannot frame it: open it in a tab of its own.'
                  : 'Start the viewer to zoom into this map, from the landscape down to the code.'}
              </p>
            </Card>
          )}
          {map.features.length > 0 && (
            <Card>
              <CardTitle>Features</CardTitle>
              <div className="flex gap-2 flex-wrap">
                {map.features.map((feature) => (
                  <span key={feature.title} title={`Carried by ${feature.carried_by.join(', ')}`}>
                    <Badge variant="aim">{feature.title}</Badge>
                  </span>
                ))}
              </div>
            </Card>
          )}
          <Card>
            <CardTitle>Landscape</CardTitle>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
              {map.landscape.map((top) => (
                <div key={top.id} className="rounded-md border border-border p-3 grid" style={{ gap: 6, alignContent: 'start' }}>
                  <div className="flex gap-2 items-center flex-wrap">
                    <span className="text-sm font-semibold">{top.title}</span>
                    <Badge variant="muted">{top.kind}</Badge>
                  </div>
                  {top.technology && <span className={MUTED}>{top.technology}</span>}
                  {top.description && <p className="text-[13px]">{top.description}</p>}
                  {top.parts.length > 0 && (
                    <ul className="grid gap-0.5 text-[13px]">
                      {top.parts.map((part) => (
                        <li key={part.id} title={part.description}>
                          {part.title}
                          <span className={MUTED}> · {part.files} files</span>
                        </li>
                      ))}
                      {top.more_parts > 0 && <li className={MUTED}>and {top.more_parts} more</li>}
                    </ul>
                  )}
                  {top.parts.length === 0 && top.files > 0 && <span className={MUTED}>{top.files} files</span>}
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted">{label}</span>
      {children}
      <span className={MUTED}>{hint}</span>
    </label>
  )
}

function Settings({ config, onSaved }: { config: Config | null; onSaved: () => void }) {
  const api = useAppApi()
  const [viewerUrl, setViewerUrl] = useState('')
  const [checkout, setCheckout] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!config) return
    setViewerUrl(config.viewer_url ?? '')
    setCheckout(config.checkout ?? '')
  }, [config])

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await api.put(`${API}/config`, { viewer_url: viewerUrl.trim() || null, checkout: checkout.trim() || null })
      onSaved()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardTitle>Settings</CardTitle>
      <div className="grid gap-4" style={{ maxWidth: 760 }}>
        <Field
          label="Viewer URL"
          hint="Where zoom-in-architecture's viewer runs, such as http://localhost:5181. Maps are published to it and opened from it."
        >
          <Input value={viewerUrl} onChange={(event) => setViewerUrl(event.target.value)} aria-label="Viewer URL" />
        </Field>
        <Field
          label="zoom-in-architecture checkout"
          hint="The folder holding spike/. Lists the stored maps while the viewer is down, lets this page start the viewer, and gives the architect its mapping commands."
        >
          <Input value={checkout} onChange={(event) => setCheckout(event.target.value)} aria-label="Checkout folder" />
        </Field>
        <ErrorLine message={error} />
        <div>
          <Btn primary onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Btn>
        </div>
      </div>
    </Card>
  )
}
