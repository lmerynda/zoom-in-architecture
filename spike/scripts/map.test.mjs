import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildGraph, hintsOf } from './graph.mjs'
import { auditPlacement, buildModel, bundle, compareMaps, followEvidence, redact, revision, toName, VIA, viaOf } from './map.mjs'
import { maxUpload, refusals, storeBundle, storedMap, storedPublished, storedSource, uploadRefusal, writeAtomic } from './store.mjs'

const graph = buildGraph(join(import.meta.dirname, '../test/fixtures/polyglot'))
const map = JSON.parse(readFileSync(join(import.meta.dirname, '../test/fixtures/polyglot-map.json'), 'utf8'))
const edit = f => { const m = structuredClone(map); f(m); return m }
const build = (m = map, opts = {}) => buildModel(graph, m, { name: 'shop', ...opts })
const at = (r, path) => r.model.elements.find(e => e.metadata?.path === path)

describe('buildModel', () => {
  const r = build()

  it('publishes a clean map without errors or warnings', () => {
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
    // 37 relations: 31 code uses, 3 type-only imports (kept, marked), 3 runtime links.
    expect(r.stats).toEqual({ nodes: 15, files: 39, relations: 37, links: 3, unplaced: 0 })
    const kinds = r.model.relations.reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] ?? 0) + 1 }), {})
    expect(kinds).toEqual({ code: 31, types: 3, runtime: 3 })
    // A code use says why it exists: the lines of its file that name what it brings in.
    expect(r.model.relations.filter(x => x.kind === 'code').every(x => x.lines?.length > 0)).toBe(true)
  })

  it('nests nodes by id and files under the node that holds them', () => {
    const el = id => r.model.elements.find(e => e.id === id)
    expect(el('web.shopping').parent).toBe('web')
    expect(el('customer')).toMatchObject({ parent: null, kind: 'actor', shape: 'person' })
    expect(at(r, 'web/src/main.ts')).toMatchObject({ id: 'web.shopping.main', parent: 'web.shopping', kind: 'code', title: 'main', description: 'Starts the shop front end.' })
    expect(at(r, 'web/src/main.ts').metadata).toMatchObject({ lines: '6' })
  })

  it('lets an exact path beat a glob, and a longer glob beat a shorter one', () => {
    expect(at(r, 'web/src/api.ts').parent).toBe('web.orders')
    expect(at(r, 'web/src/ui/cart.ts').parent).toBe('web.shopping')
  })

  it('tells same-named files in one node apart by folder', () => {
    // game/src/main.rs and engine/src/lib.rs are fine; give the game two mains.
    const twin = build(edit(m => { m.nodes.find(n => n.id === 'web.shopping').files.push('game/src/main.rs') }))
    expect(at(twin, 'web/src/main.ts').title).toBe('src/main')
    expect(at(twin, 'game/src/main.rs').title).toBe('src/main')
    expect(at(twin, 'web/src/main.ts').id).not.toBe(at(twin, 'game/src/main.rs').id)
  })

  it('draws relations between files from the graph only, and links from the map', () => {
    const rel = (a, b) => r.model.relations.find(x => x.source === a && x.target === b)
    expect(rel(at(r, 'web/src/main.ts').id, at(r, 'web/src/ui/cart.ts').id).title).toBe('cart')
    // Every name a use imports, for the viewer to tell which one a cited line uses.
    expect(rel(at(r, 'web/src/main.ts').id, at(r, 'web/src/ui/cart.ts').id).names).toEqual(['cart'])
    expect(rel('customer', 'web').names).toBeUndefined()
    expect(rel('customer', 'web').title).toBe('shops in a browser')
    expect(rel(at(r, 'web/src/api.ts').id, at(r, 'server/src/main/java/com/shop/orders/OrderController.java').id).evidence).toHaveLength(2)
  })

  it('carries each cited line into the model, so the viewer can show it', () => {
    const rel = r.model.relations.find(x => x.title === 'GET /api/orders')
    expect(rel.evidence).toEqual([
      { at: 'web/src/api.ts:1', line: 1, code: "export const load = async () => (await fetch('/api/orders')).json()" },
      { at: 'server/src/main/java/com/shop/orders/OrderController.java:11', line: 11, code: '@GetMapping("/api/orders")' },
    ])
    // A range drops its shared indentation and keeps its own.
    const ranged = build(edit(m => { m.links[1].evidence[1] = 'server/src/main/java/com/shop/orders/OrderController.java:11-12' }))
    expect(ranged.model.relations.find(x => x.title === 'GET /api/orders').evidence[1].code).toBe('@GetMapping("/api/orders")\npublic List<Order> all() { return repository.findAll(); }')
    // Graph relations are their own proof and carry none.
    expect(r.model.relations.find(x => x.title === 'cart').evidence).toBeUndefined()
  })

  it('refuses links without evidence, with broken evidence, or to unknown ends', () => {
    const bad = build(edit(m => {
      m.links.push({ from: 'web.orders', to: 'db', title: 'guess' })
      m.links.push({ from: 'web.orders', to: 'db', evidence: ['web/src/api.ts:99'] })
      m.links.push({ from: 'web.orders', to: 'web/eslint.config.mjs', evidence: ['web/src/api.ts:1'] })
    }))
    expect(bad.errors).toEqual([
      'link web.orders → db needs evidence: file:line where the code makes the call',
      'link web.orders → db: evidence "web/src/api.ts:99" is past the end of the file (4 lines)',
      'link web.orders → web/eslint.config.mjs: web/eslint.config.mjs is neither a node id nor an application file',
    ])
  })

  it('carries how a link travels, refuses an unknown via and warns when a link between code parts says none', () => {
    const rel = t => r.model.relations.find(x => x.title === t)
    expect(rel('GET /api/orders').via).toBe('HTTP')
    expect(rel('orders').via).toBe('JPA')
    // A person using an app is not a protocol: no via, no warning.
    expect(rel('shops in a browser').via).toBeUndefined()
    expect(r.warnings.filter(w => w.includes('via'))).toEqual([])
    const bad = build(edit(m => { m.links[1].via = 'http'; m.links[2].via = 'carrier pigeon' }))
    expect(bad.errors).toEqual([
      'link web/src/api.ts → server/src/main/java/com/shop/orders/OrderController.java has via "http"; spell it HTTP',
      `link server/src/main/java/com/shop/orders/OrderRepository.java → db has via "carrier pigeon"; use one of ${VIA.join(', ')}`,
    ])
    // A live re-import publishes past a missing end, but never with a via the viewer does not know.
    const loose = build(edit(m => { m.links.push({ from: 'web/src/gone.ts', to: 'db', via: 'htp', evidence: ['web/src/api.ts:1'] }) }), { loose: true })
    expect(loose.errors).toEqual(['link web/src/gone.ts → db has via "htp"; use one of ' + VIA.join(', ')])
    // None said: the warning suggests what the cited lines read like, when they agree.
    const none = build(edit(m => { delete m.links[1].via; delete m.links[2].via }))
    expect(none.errors).toEqual([])
    expect(none.warnings.map(w => w.replace(/: one of .*?(?= \(|$)/, ': …'))).toEqual([
      'link web/src/api.ts → server/src/main/java/com/shop/orders/OrderController.java says no via, how it travels: … (its evidence reads like HTTP)',
      'link server/src/main/java/com/shop/orders/OrderRepository.java → db says no via, how it travels: … (its evidence reads like JPA)',
    ])
  })

  it('carries what a hand-off passes on, and warns when a request link cites a file written instead of a request and its handler', () => {
    // main.ts line 1 marked as the scanner marks a file write; a link from it over HTTP to the controller.
    const g = structuredClone(graph)
    g.files.find(f => f.path === 'web/src/main.ts').hints.push({ line: 1, kind: 'file', text: "writeFileSync('orders.json', text)" })
    const link = extra => edit(m => { m.links.push({ from: 'web/src/main.ts', to: 'server/src/main/java/com/shop/orders/OrderController.java', title: 'orders.json', via: 'HTTP', evidence: ['web/src/main.ts:1', 'server/src/main/java/com/shop/orders/OrderController.java:11'], ...extra }) })
    const run = m => buildModel(g, m, { name: 'shop' })
    const call = run(link({}))
    expect(call.errors).toEqual([])
    expect(call.warnings).toEqual(['link web/src/main.ts → server/src/main/java/com/shop/orders/OrderController.java over HTTP: evidence "web/src/main.ts:1" touches a file, not a request or the handler that answers it; if one end writes what the other reads later, name it with through'])
    expect(call.model.relations.find(x => x.title === 'orders.json').through).toBeUndefined()
    // Named as a hand-off, it is one: no warning, and the model carries it, trimmed, in any script.
    const hand = run(link({ through: ' bestellungen/*.json ' }))
    expect([hand.errors, hand.warnings]).toEqual([[], []])
    expect(hand.model.relations.find(x => x.title === 'orders.json').through).toBe('bestellungen/*.json')
    // Not a request transport: a file line is what a File or a store link cites.
    expect(run(link({ via: 'File' })).warnings).toEqual([])
    // A through that names nothing is refused.
    for (const bad of ['', '  ', 3]) expect(run(link({ through: bad })).errors).toEqual([`link web/src/main.ts → server/src/main/java/com/shop/orders/OrderController.java has through ${JSON.stringify(bad)}; name what one end writes and the other reads ("models/*.json")`])
    // The polyglot map's real call cites its request and handler: never warned.
    expect(build().warnings).toEqual([])
  })

  it('warns when a request link cites a process or store line, and not when the same line also makes the request', () => {
    // As zoom.mjs:247 was: a `git show` cited on the HTTP link that uploads bundles.
    const g = structuredClone(graph), hints = g.files.find(f => f.path === 'web/src/main.ts').hints
    hints.push({ line: 1, kind: 'process', text: "execFileSync('git', ['show'])" }, { line: 2, kind: 'store', text: 'db.query(x)' })
    const link = (evidence, via = 'HTTP') => buildModel(g, edit(m => { m.links.push({ from: 'web/src/main.ts', to: 'server/src/main/java/com/shop/orders/OrderController.java', title: 'orders', via, evidence }) }), { name: 'shop' }).warnings
    const to = 'server/src/main/java/com/shop/orders/OrderController.java:11'
    expect(link(['web/src/main.ts:1', 'web/src/main.ts:2', to])).toEqual([
      'link web/src/main.ts → server/src/main/java/com/shop/orders/OrderController.java over HTTP: evidence "web/src/main.ts:1" is a process line, not a request or the handler that answers it',
      'link web/src/main.ts → server/src/main/java/com/shop/orders/OrderController.java over HTTP: evidence "web/src/main.ts:2" is a store line, not a request or the handler that answers it',
    ])
    expect(link(['web/src/main.ts:1', to], 'Process')).toEqual([])
    // A range that also holds the call is the request: not warned.
    hints.push({ line: 3, kind: 'call', text: "fetch('/api/orders')" })
    expect(link(['web/src/main.ts:2-3', to], 'gRPC')).toEqual([])
  })

  it('warns when a request link’s request names a route none of its cited handlers serves, as the viewer pairs them', () => {
    const link = (evidence, extra = {}) => build(edit(m => { m.links[1] = { ...m.links[1], evidence, ...extra } })).warnings
    const api = n => `web/src/api.ts:${n}`, handler = 'server/src/main/java/com/shop/orders/OrderController.java:11'
    // GET /api/orders is served; the pay request's /api/orders/{id}/pay is not, whatever order the lines are cited in.
    const pay = 'link web/src/api.ts → server/src/main/java/com/shop/orders/OrderController.java over HTTP: request "web/src/api.ts:2" asks for /api/orders/*/pay, and no handler the link cites serves it (they serve GET /api/orders); cite the handler of that route'
    expect(link([api(1), api(2), handler])).toEqual([pay])
    expect(link([handler, api(2), api(1)])).toEqual([pay])
    // Its request and the handler of its route: nothing to say. No handler cited at all: nothing to compare with.
    expect(link([api(1), handler])).toEqual([])
    expect(link([api(1), api(2)])).toEqual([])
    // A hand-off pairs writes with reads, and a transport that is no request is not asked for a handler.
    expect(link([api(2), handler], { through: 'orders.json' })).toEqual([])
    expect(link([api(2), handler], { via: 'Process' })).toEqual([])
  })

  it('reads the via a marked line suggests, through the scanner’s own marks, and says nothing when the line does not tell', () => {
    // Each line as the scanner marks it, then what it reads like.
    const v = line => { const [h] = hintsOf(line); return h ? `${h.kind} ${viaOf(h)}` : 'unmarked' }
    expect(v("export const load = async () => (await fetch('/api/orders')).json()")).toBe('call HTTP')
    expect(v("const settings = await fetch('/settings/smtp')")).toBe('call HTTP')
    expect(v("fetch('/graphql', { method: 'POST' })")).toBe('call GraphQL')
    expect(v('@router.websocket("/chat")')).toBe('route WebSocket')
    expect(v('@GetMapping("/api/orders")')).toBe('route HTTP')
    expect(v('server = smtplib.SMTP(host)')).toBe('call SMTP')
    expect(v('public interface OrderRepository extends JpaRepository<Order, Long> {}')).toBe('store JPA')
    // Spring Data's Crud repository sits over JPA, MongoDB or others alike.
    expect(v('interface Orders extends CrudRepository<Order, Long> {}')).toBe('store null')
    expect(v('interface Orders extends MongoRepository<Order, String> {}')).toBe('store MongoDB')
    expect(v('private final JdbcTemplate jdbc;')).toBe('store JDBC')
    expect(v('orders = session.exec(select(Order)).all()')).toBe('store ORM')
    expect(v('db, err := sql.Open("postgres", url)')).toBe('store SQL')
    expect(v('client := redis.NewClient(&opts)')).toBe('store Redis')
    expect(v("localStorage.setItem('cart', x)")).toBe('store null')
    expect(v('const events = new EventSource(url)')).toBe('socket SSE')
    expect(v('s := grpc.NewServer()')).toBe('socket gRPC')
    expect(v('conn, err := net.Dial("udp", addr)')).toBe('socket UDP')
    expect(v('ln, err := net.Listen("tcp", ":9000")')).toBe('socket TCP')
    expect(v("const socket = new WebSocket('wss://game.example/ws')")).toBe('socket WebSocket')
    expect(v('producer = KafkaProducer(bootstrap_servers=servers)')).toBe('queue Kafka')
    expect(v("app = Celery('tasks', broker='redis://localhost')")).toBe('queue Redis')
    expect(v("app = Celery('tasks', broker='amqp://guest@localhost')")).toBe('queue AMQP')
    // Queuing a task says nothing of the broker.
    expect(v('send_email.delay(order.id)')).toBe('queue null')
    expect(v("window.parent.postMessage('ready', '*')")).toBe('message IPC')
    expect(v('@Scheduled(fixedRate = 5000)')).toBe('schedule null')
  })

  it('lists where the code starts work without an HTTP request, each on its file’s card, mains first', () => {
    const starts = buildGraph(join(import.meta.dirname, '../test/fixtures/starts'))
    const jobs = {
      nodes: [{ id: 'server', kind: 'app', title: 'Jobs', files: ['server/**'] }, { id: 'web', kind: 'webapp', title: 'Status', files: ['web/**'] }, { id: 'tools', kind: 'app', title: 'Tools', files: ['tools/**', 'gosvc/**', 'py/**'] }],
      features: [{ title: 'Jobs', nodes: ['server', 'web', 'tools'] }],
    }
    const built = buildModel(starts, jobs, { name: 'jobs' })
    expect(built.errors).toEqual([])
    const els = new Set(built.model.elements.map(e => e.id))
    expect(built.model.entryPoints.every(e => els.has(e.element))).toBe(true)
    expect(built.model.entryPoints.map(e => `${e.kind} ${e.element}:${e.line}${e.name ? ` ${e.name}` : ''}`)).toEqual([
      'main server.jobsApplication:5 main', 'main tools.cli:1', 'main tools.importer:8', 'main tools.main:6 main',
      'schedule server.cleanup:6 sweep', 'schedule server.cleanup:11 hourly', 'schedule tools.main:7', 'schedule web.main:4',
      'message server.events:5 onOrder', 'message server.events:10 ready', 'message web.live:3', 'message web.live:4',
      'socket server.chatEndpoint:4 ChatEndpoint', 'socket web.server:3',
    ])
    expect(built.model.entryPoints[4]).toEqual({ kind: 'schedule', element: 'server.cleanup', line: 6, text: '@Scheduled(fixedRate = 5000)', name: 'sweep' })
    // Code with none lists none.
    expect(r.model.entryPoints.filter(e => e.kind !== 'main' && e.kind !== 'schedule')).toEqual([])
  })

  it('warns about evidence in a file at neither end of the link', () => {
    // A real route line, but in the Api, which this link does not touch.
    const r2 = build(edit(m => { m.links[1].evidence = ['web/src/api.ts:1', 'src/Api/Controllers/OrdersController.cs:2'] }))
    expect(r2.errors).toEqual([])
    expect(r2.warnings).toEqual(['link web/src/api.ts → server/src/main/java/com/shop/orders/OrderController.java: evidence "src/Api/Controllers/OrdersController.cs:2" is in src/Api/Controllers/OrdersController.cs, which is at neither end of the link'])
    // Under a node end, and in config, evidence is fine.
    const r3 = build(edit(m => { m.links.push({ from: 'server.orders', to: 'db', via: 'JPA', evidence: ['server/src/main/java/com/shop/orders/OrderRepository.java:5', 'server/src/main/resources/application.properties:1'] }) }))
    expect(r3.warnings).toEqual([])
  })

  it('lists marked lines that no link cites, leaving out timers', () => {
    expect(r.uncited.map(u => `${u.path}:${u.line} ${u.kind}`)).toEqual(['game/www/hud.js:3 message', 'goapp/cmd/server/main.go:13 route', 'goapp/cmd/server/main.go:15 route', 'goapp/internal/store/store.go:10 store', 'goapp/web/assets/app.js:2 call', 'py/src/shopkit/api.py:7 route', 'py/src/shopkit/api.py:9 store', 'py/src/shopkit/api.py:13 route', 'py/src/shopkit/models.py:3 store', 'py/src/shopkit/orders.py:10 call', 'src/Api/wwwroot/app.js:3 call', 'web/src/api.ts:2 call', 'web/src/ui/cart.ts:3 store'])
  })

  it('accepts evidence from a direct caller of a file end', () => {
    // main.ts imports api.ts, the link's start: supporting evidence, though not a marked line.
    const r2 = build(edit(m => { m.links[1].evidence.push('web/src/main.ts:2') }))
    expect(r2.warnings.filter(w => w.includes('neither end'))).toEqual([])
  })

  it('accepts evidence two references from a file end, such as the router that mounts a route', () => {
    // index.ts re-exports cart.ts, which imports api.ts, the link's start.
    const r2 = build(edit(m => { m.links[1].evidence.push('web/src/ui/index.ts:1') }))
    expect(r2.warnings.filter(w => w.includes('neither end'))).toEqual([])
  })

  it('names the nearest marked line when evidence has drifted', () => {
    const r2 = build(edit(m => { m.links[1].evidence = ['web/src/api.ts:1', 'server/src/main/java/com/shop/orders/OrderController.java:12'] }))
    expect(r2.warnings).toHaveLength(1)
    expect(r2.warnings[0]).toContain('(nearest marked line: server/src/main/java/com/shop/orders/OrderController.java:11 route @GetMapping("/api/orders"))')
  })

  it('refuses bad nodes and files that are not application code', () => {
    const bad = build(edit(m => {
      m.nodes.push({ id: 'web.x.y', kind: 'component', title: 'Orphan' })
      m.nodes.push({ id: 'Bad Id', kind: 'component', title: 'x' })
      m.nodes.push({ id: 'tools', kind: 'gadget', title: 'Tools', files: ['web/vite.config.ts'] })
    }))
    expect(bad.errors).toEqual([
      'node id "Bad Id" must be dot-separated segments like "web.checkout"',
      'node "tools" has kind "gadget"; use one of actor, system, app, webapp, library, component, database, queue, external',
      'node "web.x.y" has no parent node "web.x"',
      'node "tools" lists web/vite.config.ts, which is not an application file (no entry point reaches it)',
    ])
  })

  it('places files the map misses beside their neighbours, an error unless loose', () => {
    const partial = edit(m => { m.nodes.find(n => n.id === 'web.shopping').files = ['shared/index.js', 'web/src/main.ts'] })
    const strict = build(partial)
    expect(strict.tree.find(n => n.id === 'web')).toMatchObject({ files: 6, voted: 3 })
    expect(strict.errors).toEqual(['3 application files are not in the map: web/src/ui/cart.ts, web/src/ui/index.ts, web/src/ui/types.ts'])
    const loose = build(partial, { loose: true })
    expect(loose.errors).toEqual([])
    // cart.ts imports api.ts (Orders client) and is imported by main.ts (Shopping): a tie goes to the first vote.
    expect(['web.shopping', 'web.orders']).toContain(at(loose, 'web/src/ui/cart.ts').parent)
  })

  it('lets live re-imports publish through code drift, as warnings', () => {
    const drifted = edit(m => {
      m.nodes.find(n => n.id === 'web.orders').files.push('web/src/deleted.ts')
      m.links.push({ from: 'web/src/deleted.ts', to: 'db', evidence: ['web/src/api.ts:1'] })
      m.links[1].evidence = ['web/src/api.ts:40']
    })
    expect(build(drifted).errors).toHaveLength(3)
    const loose = build(drifted, { loose: true })
    expect(loose.errors).toEqual([])
    expect(loose.warnings).toHaveLength(3)
    // The link to a deleted file is skipped; the one with a stale line still draws, its line marked as gone.
    expect(loose.stats.relations).toBe(37)
    expect(loose.model.relations.find(x => x.title === 'GET /api/orders').evidence[0]).toEqual({ at: 'web/src/api.ts:40', line: 40, code: null })
  })

  it('collects files with no placed neighbour under Unplaced', () => {
    const r2 = build(edit(m => { m.nodes = m.nodes.filter(n => n.id !== 'game') }), { loose: true })
    expect(at(r2, 'game/src/main.rs').parent).toBe('unplaced')
    expect(r2.model.elements.find(e => e.id === 'unplaced').title).toBe('Unplaced')
  })

  it('marks each node with the features it carries, so readers can travel to them', () => {
    const el = id => r.model.elements.find(e => e.id === id)
    expect(el('server.orders').features).toEqual(['Order tracking'])
    expect(el('server').features).toEqual([])
  })

  it('holds the map to its features: declared nodes, near the top, and no top-level app without one', () => {
    const bad = build(edit(m => {
      m.features.push({ title: 'Ghost', nodes: ['nowhere'] }, { title: 'Empty', nodes: [] }, { nodes: ['web'] })
      m.nodes.push({ id: 'web.shopping.cart', kind: 'component', title: 'Cart' }, { id: 'web.shopping.cart.lines', kind: 'component', title: 'Lines', files: ['web/src/ui/cart.ts'] })
      m.features.push({ title: 'Cart lines', nodes: ['web.shopping.cart.lines'] })
      m.features = m.features.filter(f => f.title !== 'Shop kit')
    }))
    expect(bad.errors).toEqual(['feature "Ghost" names "nowhere", which is neither a node the map declares nor an application file', 'feature "Empty" names no nodes', 'a feature has no title'])
    expect(bad.warnings.filter(w => w.includes('feature'))).toEqual([
      'feature "Cart lines" sits at "web.shopping.cart.lines", 4 levels down: give it a node in the top 3 levels',
      'top-level app "py" carries no feature: put it under a system node if it is a tool, or name the feature it serves',
      'top-level app "goapp" carries no feature: put it under a system node if it is a tool, or name the feature it serves',
    ])
    expect(build(edit(m => { delete m.features })).warnings).toEqual(['the map lists no features: name the product’s headline features and the nodes that carry them'])
  })

  it('keeps the top level to libraries two product parts share, dev tools not counted', () => {
    const libs = w => w.filter(s => s.includes('librar'))
    // The engine only the game uses, and the helpers the storefront and a demo use, are not shared.
    const split = m => {
      m.nodes.find(n => n.id === 'game').files = ['game/**']
      m.nodes.find(n => n.id === 'web.shopping').files = ['web/src/**']
      m.nodes.push({ id: 'engine', kind: 'library', title: 'Engine', files: ['engine/**'] }, { id: 'shared', kind: 'library', title: 'Shared', files: ['shared/**'] })
    }
    const unpublished = { ...graph, projects: graph.projects.map(p => ({ ...p, published: false })) }
    // One the tools use too stays a library, inside the shared-library node, so they don't seem to reach into the app.
    expect(libs(buildModel(unpublished, edit(split), { name: 'shop' }).warnings)).toEqual([
      'top-level library "engine" is used only by "game": fold it into "game"',
      'top-level library "shared" is used by one product part, "web", and dev tools: make it a component of the shared-library node',
    ])
    // As the only library, it is the shared-library node.
    const alone = edit(m => { split(m); m.nodes = m.nodes.filter(n => n.id !== 'engine'); m.nodes.find(n => n.id === 'game').files.push('engine/**') })
    expect(libs(buildModel(unpublished, alone, { name: 'shop' }).warnings)).toEqual([])
    // A published package is a deliverable, whoever uses it.
    expect(libs(build(edit(split)).warnings)).toEqual(['top-level library "engine" is used only by "game": fold it into "game"'])
    // Libraries that ship together belong in one node.
    const many = build(edit(m => { split(m); m.nodes.push(...['a', 'b'].map(id => ({ id, kind: 'library', title: id.toUpperCase() }))) }))
    expect(libs(many.warnings)).toContain('the top level holds 4 libraries: make libraries that ship together one library node, with a component each')
  })

  it('lets a feature name files, when a layered app spreads it across layers', () => {
    const r2 = build(edit(m => { m.features.push({ title: 'Order list', nodes: ['web/src/api.ts', 'server/src/main/java/com/shop/orders/OrderController.java'] }) }))
    expect(r2.errors).toEqual([])
    expect(at(r2, 'web/src/api.ts').features).toEqual(['Order list'])
    // A top-level app carries the features of the files it holds.
    const py = build(edit(m => { m.features = m.features.filter(f => f.title !== 'Shop kit'); m.features.push({ title: 'Kit', nodes: ['py/src/shopkit/cli.py'] }) }))
    expect(py.warnings.filter(w => w.includes('"py"'))).toEqual([])
  })

  it('names models after the repo folder', () => {
    expect(toName('C:/code/KnightsOfDarkness')).toBe('knights-of-darkness')
    expect(toName('/src/my_shop')).toBe('my-shop')
  })

  it('refuses a model name the viewer could not serve, before reading the repo', () => {
    expect(() => bundle(graph.repo, map, { name: 'shop/' })).toThrow('is not a model name')
  })
})

describe('followEvidence', () => {
  const repo = join(import.meta.dirname, '../test/fixtures/polyglot')
  const cur = readFileSync(join(repo, 'web/src/api.ts'), 'utf8').split('\n')
  const cite = ev => ({ links: [{ from: 'web/src/api.ts', to: 'db', evidence: [ev] }], accepted: { [ev]: 'x' } })

  it('moves evidence to the one line that still reads as the cited line did', () => {
    // At the last commit the file had a header line, so today's line 1 was line 2.
    const r = followEvidence(repo, cite('web/src/api.ts:2'), () => ['// old header', ...cur])
    expect(r.moved).toEqual(['web/src/api.ts:2 → web/src/api.ts:1'])
    expect(r.map.links[0].evidence).toEqual(['web/src/api.ts:1'])
    // An acceptance moves with its line.
    expect(r.map.accepted).toEqual({ 'web/src/api.ts:1': 'x' })
  })

  it('follows what the map cited at --since past shifted code, once', () => {
    // Since --since a line was added on top: the call once on line 1 is on line 2, and line 1
    // now holds another call. The map cited line 1 then, so it moves, however line 1 reads now.
    const since = cite('web/src/api.ts:1')
    const r = followEvidence(repo, cite('web/src/api.ts:1'), () => cur.slice(1), since)
    expect(r.moved).toEqual(['web/src/api.ts:1 → web/src/api.ts:2'])
    // Following again from the same point moves nothing more.
    expect(followEvidence(repo, r.map, () => cur.slice(1), since).moved).toEqual([])
  })

  it('follows again after more edits, from where each line was cited at --since', () => {
    // At --since a.ts read x, A, y, B, and the map cited A (line 2) and B (line 4), B accepted.
    const dir = mkdtempSync(join(tmpdir(), 'zoom-follow-'))
    const then = ['x', 'A', 'y', 'B'], since = { links: [{ from: 'a', to: 'b', evidence: ['a.ts:2', 'a.ts:4'] }], accepted: { 'a.ts:4': 'read' } }
    const edit = lines => writeFileSync(join(dir, 'a.ts'), lines.join('\n'))
    edit(['new', ...then])
    const first = followEvidence(dir, since, () => then, since)
    expect(first.map.links[0].evidence).toEqual(['a.ts:3', 'a.ts:5'])
    // Another line on top, the map not committed meanwhile: each line follows on from where the map cited it then.
    edit(['new', 'newer', ...then])
    const second = followEvidence(dir, first.map, () => then, since)
    expect(second.moved).toEqual(['a.ts:3 → a.ts:4', 'a.ts:5 → a.ts:6'])
    expect(second.map.accepted).toEqual({ 'a.ts:6': 'read' })
    // Nothing edited since: following again moves nothing.
    expect(followEvidence(dir, second.map, () => then, since).moved).toEqual([])
    // Each line onto the other's last number: each still follows its own text.
    edit(['y', 'B', 'x', 'A'])
    expect(followEvidence(dir, second.map, () => then, since).map.links[0].evidence).toEqual(['a.ts:4', 'a.ts:2'])
    // A line added to the link since was written against today's code: it stays, and no line pairs by place.
    edit(['new', ...then])
    expect(followEvidence(dir, { links: [{ from: 'a', to: 'b', evidence: ['a.ts:3', 'a.ts:5', 'a.ts:1'] }] }, () => then, since).moved).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps a citation changed by hand in a file unchanged since --since, in the place of the one it replaced', () => {
    // At --since the link cited x (line 1); today it cites y (line 3) in its place, the file untouched.
    const dir = mkdtempSync(join(tmpdir(), 'zoom-follow-'))
    const then = ['x', 'é', 'y', '']
    writeFileSync(join(dir, 'a.ts'), then.join('\n'))
    const since = { links: [{ from: 'a', to: 'b', evidence: ['a.ts:1', 'a.ts:2'] }] }
    const r = followEvidence(dir, { links: [{ from: 'a', to: 'b', evidence: ['a.ts:3', 'a.ts:2'] }] }, () => then, since)
    expect(r.moved).toEqual([])
    expect(r.map.links[0].evidence).toEqual(['a.ts:3', 'a.ts:2'])
    rmSync(dir, { recursive: true, force: true })
  })

  it('converges when `zoom.mjs follow` runs after each of two edits to a committed repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zoom-follow-git-'))
    const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' })
    const src = Array.from({ length: 12 }, (_, k) => `const line${k + 1} = ${k + 1}`)
    const write = lines => writeFileSync(join(dir, 'a.ts'), lines.join('\n') + '\n')
    const mapFile = join(dir, 'map.json')
    write(src)
    writeFileSync(mapFile, JSON.stringify({ links: [{ from: 'a', to: 'b', evidence: ['a.ts:3', 'a.ts:7', 'a.ts:9-10'] }] }, null, 1))
    git('init', '-q')
    git('add', '.')
    git('commit', '-qm', 'map')
    const follow = () => execFileSync(process.execPath, ['scripts/zoom.mjs', 'follow', dir, mapFile], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
    const cited = () => JSON.parse(readFileSync(mapFile, 'utf8')).links[0].evidence
    write(['// one', ...src])
    expect(follow()).toMatch(/^3 evidence lines moved/)
    expect(cited()).toEqual(['a.ts:4', 'a.ts:8', 'a.ts:10-11'])
    write(['// one', '// two', ...src.slice(0, 5), '// three', ...src.slice(5)])
    expect(follow()).toMatch(/^3 evidence lines moved/)
    expect(cited()).toEqual(['a.ts:5', 'a.ts:10', 'a.ts:12-13'])
    expect(follow()).toMatch(/^0 evidence lines moved/)
    rmSync(dir, { recursive: true, force: true })
  })

  it('leaves a line that did not change, and one it cannot place for certain', () => {
    expect(followEvidence(repo, cite('web/src/api.ts:1'), () => cur).moved).toEqual([])
    // The cited text (a closing brace) now reads the same on many lines: a person decides.
    const crowd = join(import.meta.dirname, '../test/fixtures/crowd')
    const many = followEvidence(crowd, { links: [{ from: 'a', to: 'b', evidence: ['src/main/java/shop/AccountService.java:2'] }] }, () => ['', '}'])
    expect(many.moved).toEqual([])
    expect(many.left[0]).toMatch(/^src\/main\/java\/shop\/AccountService\.java:2: \d+ lines read as it did$/)
    // Evidence the map did not hold at --since was written against today's code: it stays.
    const stale = followEvidence(repo, cite('web/src/api.ts:2'), () => ['// old header', ...cur], { links: [{ from: 'x', to: 'y', evidence: ['web/src/api.ts:3'] }] })
    expect(stale.moved).toEqual([])
    const none = followEvidence(repo, cite('web/src/api.ts:1'), () => ['something that is gone'])
    expect(none.left).toEqual(['web/src/api.ts:1: no line reads as it did'])
  })
})

describe('accepted evidence', () => {
  // Line 3 declares the helper: real code, but not a line the scanner marks.
  const cite = accepted => ({ ...map, accepted, links: [...map.links, { from: 'web/src/api.ts', to: 'server/src/main/java/com/shop/orders/OrderController.java', title: 'via helper', evidence: ['web/src/api.ts:3'] }] })
  const unmarked = r => r.warnings.filter(w => w.includes('"web/src/api.ts:3"'))
  const line = 'declare const post: <T>(path: string, body: unknown) => Promise<T>'

  it('warns about an unmarked line until someone accepts it as read, and again when it changes', () => {
    expect(unmarked(buildModel(graph, cite(undefined), { name: 'shop' }))).toHaveLength(1)
    const ok = buildModel(graph, cite({ 'web/src/api.ts:3': line }), { name: 'shop' })
    expect(unmarked(ok)).toEqual([])
    expect(ok.accepted).toBe(1)
    const stale = unmarked(buildModel(graph, cite({ 'web/src/api.ts:3': 'what the line used to say' }), { name: 'shop' }))
    expect(stale).toHaveLength(1)
    expect(stale[0]).toContain('check it again')
  })
})

describe('redact', () => {
  it('masks secrets on cited lines, since evidence is uploaded and shown', () => {
    expect(redact('    password: ${DB_PASSWORD:password}')).toBe('    password: ${DB_PASSWORD:••••}')
    expect(redact('spring.datasource.password=hunter2')).toBe('spring.datasource.password=••••')
    expect(redact('  "apiKey": "sk-123"')).toBe('  "apiKey": ••••')
    expect(redact('const token = process.env.TOKEN')).toBe('const token = ••••')
    // A line with no secret on it reads as it is.
    expect(redact('    url: jdbc:postgresql://db:5432/kod')).toBe('    url: jdbc:postgresql://db:5432/kod')
  })
})

describe('bundle and store', () => {
  const repo = join(import.meta.dirname, '../test/fixtures/polyglot')
  const { bundle: b } = bundle(repo, map, { name: 'shop' })
  const shown = b.model.elements.map(e => e.metadata?.path).filter(Boolean)

  it('carries everything the viewer shows: the map, the models and every shown file\'s source', () => {
    expect(Object.keys(b.sources).sort()).toEqual([...shown].sort())
    expect(b.sources['web/src/api.ts']).toBe(readFileSync(join(repo, 'web/src/api.ts'), 'utf8'))
    expect(b.requests.elements.length).toBeGreaterThan(0)
    // Nothing in it says where the project lives.
    expect(JSON.stringify(b)).not.toContain(JSON.stringify(graph.repo).slice(1, -1))
  })

  it('records the commit it was built from, so a re-map can list what changed since', () => {
    const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    expect(b.published).toMatchObject({ commit: head, dirty: expect.any(Boolean) })
    expect(Date.now() - Date.parse(b.published.at)).toBeLessThan(60_000)
    // Outside git there is no commit to name, only the time.
    const plain = mkdtempSync(join(tmpdir(), 'zoom-nogit-'))
    try { expect(revision(plain)).toBe(null) } finally { rmSync(plain, { recursive: true, force: true }) }
  })

  it('is stored and served on its own, with no way back to the repository', () => {
    const root = mkdtempSync(join(tmpdir(), 'zoom-store-'))
    try {
      storeBundle(b, root)
      expect(readdirSync(join(root, 'imports/shop')).sort()).toEqual(['import.json', 'last.json', 'map.json', 'sources'])
      expect(JSON.parse(readFileSync(join(root, 'imports/shop/import.json'), 'utf8'))).toEqual({ title: b.model.title, published: b.published })
      expect(storedPublished('shop', root)).toEqual(b.published)
      expect(String(storedSource('shop', 'web/src/api.ts', root))).toBe(b.sources['web/src/api.ts'])
      // Only files the model shows, never a path out of the store.
      expect(storedSource('shop', 'package.json', root)).toBe(null)
      expect(storedSource('shop', '../import.json', root)).toBe(null)
      expect(JSON.parse(storedMap('shop', root))).toEqual(map)
      expect(JSON.parse(readFileSync(join(root, 'public/models/index.json'), 'utf8'))).toEqual([{ name: 'shop', title: b.model.title, source: 'import', at: b.published.at, views: ['requests'] }])
      // A later upload replaces the sources whole: a file the model no longer shows is gone.
      const smaller = structuredClone(b)
      delete smaller.sources['web/src/api.ts']
      storeBundle(smaller, root)
      expect(existsSync(join(root, 'imports/shop/sources/web/src/api.ts'))).toBe(false)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('takes uploads up to a size, as JSON, from no other site\'s page, and with the token when the service has one', () => {
    expect(maxUpload({})).toBe(64 * 1024 * 1024)
    expect(maxUpload({ ZOOM_MAX_UPLOAD_MB: '8' })).toBe(8 * 1024 * 1024)
    const json = { host: 'localhost:5180', 'content-type': 'application/json' }
    // What `zoom.mjs publish` sends: JSON, no Origin.
    expect(uploadRefusal(json, {})).toBe(null)
    expect(uploadRefusal({ ...json, 'content-type': 'Application/JSON; charset=utf-8' }, {})).toBe(null)
    expect(uploadRefusal({ ...json, origin: 'http://localhost:5180' }, {})).toBe(null)
    // A page elsewhere can POST text/plain or a form without a preflight; neither is an upload.
    expect(uploadRefusal({ ...json, 'content-type': 'text/plain' }, {})?.status).toBe(415)
    expect(uploadRefusal({ ...json, 'content-type': 'application/x-www-form-urlencoded' }, {})?.status).toBe(415)
    expect(uploadRefusal({ host: json.host }, {})?.status).toBe(415)
    // A page on another origin is refused even with JSON: another port, another host, an opaque origin.
    expect(uploadRefusal({ ...json, origin: 'https://evil.example' }, {})?.status).toBe(403)
    expect(uploadRefusal({ ...json, origin: 'http://localhost:3000' }, {})?.status).toBe(403)
    expect(uploadRefusal({ ...json, origin: 'null' }, {})?.status).toBe(403)
    expect(uploadRefusal({ ...json, origin: '' }, {})?.status).toBe(403)
    // A shared service takes uploads with its token only.
    expect(uploadRefusal(json, { ZOOM_TOKEN: 't0k' })?.status).toBe(401)
    expect(uploadRefusal({ ...json, authorization: 'Bearer nope' }, { ZOOM_TOKEN: 't0k' })?.status).toBe(401)
    expect(uploadRefusal({ ...json, authorization: 'Bearer t0k' }, { ZOOM_TOKEN: 't0k' })).toBe(null)
    expect(uploadRefusal({ ...json, authorization: 'Bearer t0k', origin: 'https://evil.example' }, { ZOOM_TOKEN: 't0k' })?.status).toBe(403)
  })

  it('refuses sources the model does not show, and paths out of the store', () => {
    expect(refusals({ ...b, sources: { '../../etc/passwd': 'x' } })).toEqual(['source "../../etc/passwd" is not a file the model shows'])
    expect(refusals({ ...b, name: '../x' })[0]).toContain('is not a model name')
  })

  it('never writes or serves a file out of the import, even one the model shows, by this platform\'s separators', () => {
    const root = mkdtempSync(join(tmpdir(), 'zoom-store-'))
    // On Windows "\" separates too, so this climbs out of imports/ there.
    const out = ['..', '..', '..', 'evil.txt'].join(sep)
    const shows = p => ({ ...b, model: { ...b.model, elements: [...b.model.elements, { id: 'x', metadata: { path: p } }] } })
    try {
      for (const p of [out, join(root, 'abs.txt'), 'ok/../../../evil.txt', '..']) {
        expect(refusals({ ...shows(p), sources: { [p]: 'x' } }, root)).toEqual([`source "${p}" is not a file the model shows`])
        expect(() => storeBundle({ ...shows(p), sources: { [p]: 'x' } }, root)).toThrow('is not a file the model shows')
      }
      expect(existsSync(join(root, 'evil.txt'))).toBe(false)
      expect(existsSync(join(root, 'abs.txt'))).toBe(false)
      // A model may show such a path with no source; reading it must not climb out either.
      writeFileSync(join(root, 'secret.txt'), 'secret')
      const peek = ['..', '..', '..', 'secret.txt'].join(sep)
      storeBundle(shows(peek), root)
      expect(storedSource('shop', peek, root)).toBe(null)
      expect(String(storedSource('shop', 'web/src/api.ts', root))).toBe(b.sources['web/src/api.ts'])
      // A name that merely starts with dots is still a plain file inside.
      expect(refusals({ ...shows('..dots.ts'), sources: { '..dots.ts': 'x' } }, root)).toEqual([])
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})

describe('compareMaps', () => {
  it('scores a map against itself as identical', () => {
    const c = compareMaps(graph, map, map)
    expect([c.topLevel, c.leaf]).toEqual([1, 1])
    expect(c.processLinks).toMatchObject({ shared: 3, onlyA: [], onlyB: [] })
  })

  it('sees regrouping inside a process, renamed ids, and a missing link', () => {
    // Same processes under other ids; the storefront split differently; one link dropped.
    const b = edit(m => {
      for (const n of m.nodes) n.id = n.id.replace(/^web/, 'shop')
      m.nodes.find(n => n.id === 'shop.shopping').files = ['shared/index.js', 'web/src/main.ts']
      m.nodes.find(n => n.id === 'shop.orders').files = ['web/src/api.ts', 'web/src/ui/**']
      m.links = m.links.filter(l => l.to !== 'db').map(l => ({ ...l, to: l.to.replace(/^web$/, 'shop') }))
    })
    const c = compareMaps(graph, map, b)
    expect(c.topLevel).toBe(1)
    expect(c.leaf).toBeLessThan(1)
    expect(c.pairs.find(p => p.a === 'Shopping')).toMatchObject({ b: 'Orders client', files: 5 })
    expect(c.processLinks.onlyA).toEqual(['Orders server → [database]'])
    expect(c.fileLinks).toEqual({ a: 1, b: 1, shared: 1 })
  })
})

describe('zoom why', () => {
  it('shows where a file sits and who uses it, by node', () => {
    const out = execFileSync(process.execPath, ['scripts/zoom.mjs', 'why', 'test/fixtures/polyglot', 'test/fixtures/polyglot-map.json', 'web/src/api.ts'], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
    expect(out.split('\n')).toEqual(['web/src/api.ts is in web.orders', 'Used by 2 files:', '  web.shopping  2  main.ts, cart.ts', 'Uses 0 files:', ''])
  })
})

describe('zoom trace --out', () => {
  const zoom = (args, cwd) => spawnSync(process.execPath, ['scripts/zoom.mjs', 'trace', cwd, ...args], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
  it('makes a folder that does not exist yet before the run, not after it', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'zoom-out-'))
    try {
      const out = join(tmp, 'new', 'deeper', 'traced.json')
      zoom(['--out', out, '--', process.execPath, '-e', '0'], tmp)
      expect(existsSync(join(tmp, 'new', 'deeper'))).toBe(true)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }, 20000)
  it('stops before running the command when the folder cannot be made', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'zoom-out-'))
    try {
      writeFileSync(join(tmp, 'a-file'), '')
      // A script file, not -e: on Windows the command runs through a shell, which would mangle quotes.
      const ran = join(tmp, 'ran')
      writeFileSync(join(tmp, 'mark.cjs'), `require('fs').writeFileSync(${JSON.stringify(ran)}, '')`)
      const r = zoom(['--out', join(tmp, 'a-file', 'traced.json'), '--', process.execPath, 'mark.cjs'], tmp)
      expect(r.status).toBe(1)
      expect(r.stderr).toMatch(/a-file/)
      expect(existsSync(ran)).toBe(false)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }, 20000)
})

describe('zoom check --uncited', () => {
  it('lists routes no link reaches apart from the lines still to link', () => {
    const out = execFileSync(process.execPath, ['scripts/zoom.mjs', 'check', 'test/fixtures/polyglot', 'test/fixtures/polyglot-map.json', '--uncited'], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
    const gaps = out.slice(out.indexOf('marked lines no link cites:'), out.indexOf('routes no link reaches'))
    expect(gaps).toContain('web/src/ui/cart.ts:3 store')
    expect(gaps).not.toContain(' route ')
    expect(out).toContain('4 routes no link reaches')
    expect(out.slice(out.indexOf('routes no link reaches'))).toContain('py/src/shopkit/api.py:7 route')
  })
})

describe('re-map helpers', () => {
  it('leaves files one map does not place out of a comparison', () => {
    const partial = edit(m => { m.nodes.find(n => n.id === 'web.shopping').files = ['shared/index.js', 'web/src/main.ts'] })
    const c = compareMaps(graph, map, partial)
    expect(c.skipped).toBe(3)
    expect([c.topLevel, c.leaf]).toEqual([1, 1])
  })

  it('audits files used mostly from a sibling node that use nothing of their own', () => {
    expect(auditPlacement(graph, map)).toEqual([{ path: 'web/src/api.ts', own: 'web.orders', ownUsers: 0, top: 'web.shopping', topUsers: 2 }])
  })
})

describe('writeAtomic', () => {
  it('replaces a file whole, leaving no temporary file behind', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zoom-'))
    try {
      const file = join(dir, 'm.json')
      writeAtomic(file, '{"a":1}')
      writeAtomic(file, '{"a":2}')
      expect(readFileSync(file, 'utf8')).toBe('{"a":2}')
      expect(existsSync(`${file}.tmp`)).toBe(false)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('this repo\'s own map', () => {
  // Edits here move the lines the self-map cites; a drifted map must fail the tests, not wait to be noticed.
  it('still checks clean against the code', () => {
    const self = JSON.parse(readFileSync(join(import.meta.dirname, '../maps/zoom-in-architecture.json'), 'utf8'))
    const r = buildModel(buildGraph(join(import.meta.dirname, '../..')), self, { name: 'self' })
    // A cited line that only moved: `node scripts/zoom.mjs follow .. maps/zoom-in-architecture.json` moves it.
    expect(r.errors, 'evidence drifted? run: node scripts/zoom.mjs follow .. maps/zoom-in-architecture.json').toEqual([])
    expect(r.warnings, 'evidence drifted? run: node scripts/zoom.mjs follow .. maps/zoom-in-architecture.json').toEqual([])
    expect(r.unplaced).toEqual([])
  })
})
