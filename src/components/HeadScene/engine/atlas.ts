import { createRng, type Rng } from './math'

/**
 * One texture holding every surface the head is built from: machined plate
 * sheets, paper cards and screens. Everything is drawn with Canvas 2D at load,
 * so there is no image to download and the type is the site's own.
 */

export type TileKind = 'plate' | 'paper' | 'screen'

export interface AtlasCell {
  readonly kind: TileKind
  /** Pixel rectangle inside the atlas. */
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  /** How often the layout picks this design, relative to the others of its kind. */
  readonly weight: number
}

export interface Palette {
  readonly paper: string
  readonly paperDeep: string
  readonly ink: string
  readonly inkDeep: string
  readonly white: string
  readonly stone: string
  readonly signal: string
  readonly tan: string
  readonly sky: string
}

export interface AtlasContent {
  /** Short statements set large on paper cards. */
  readonly notes: readonly string[]
  readonly palette: Palette
  readonly mono: string
  readonly sans: string
}

interface Design {
  readonly kind: TileKind
  readonly w: number
  readonly h: number
  /** Defaults to 1. Loud designs (single glyphs, flat swatches) are picked less often. */
  readonly weight?: number
  readonly draw: (ctx: CanvasRenderingContext2D, w: number, h: number, c: AtlasContent) => void
}

export const ATLAS_SIZE = 2048
/** Space between cells, filled with each cell's own edge colour so mipmaps don't bleed. */
const GUTTER = 8

// --- Illustrative snippets (set as microtext; not claims about any codebase) ---

const RUST_LEDGER = `pub struct Ledger {
    entries: Vec<Entry>,
    clock: HybridClock,
}

impl Ledger {
    pub fn apply(&mut self, op: Op) -> Result<()> {
        let stamp = self.clock.tick();
        self.entries.push(Entry::new(stamp, op));
        Ok(())
    }
}`

const RUST_TOOL = `#[tool(name = "accounts.list")]
async fn list_accounts(
    ctx: &Context,
) -> Result<Vec<Account>> {
    // Ask before reading anything.
    ctx.require(Scope::Read)?;
    let db = ctx.store().await?;
    Ok(db.accounts().all()?)
}`

const RUST_MERGE = `fn merge(a: &Doc, b: &Doc) -> Doc {
    let mut out = a.clone();
    for (key, entry) in b.iter() {
        match out.get(key) {
            Some(mine) if mine.stamp >= entry.stamp => {}
            _ => out.insert(key, entry.clone()),
        }
    }
    out
}`

const TS_SYNC = `export async function sync(store: Store) {
  const pending = await store.outbox()
  for (const change of pending) {
    // Local writes win until proven otherwise.
    await store.apply(change)
  }
  return store.head()
}`

const TS_SERVER = `const server = createServer({
  name: 'local',
  tools: [listAccounts, addEntry],
  permissions: { default: 'read' },
})

await server.listen(stdio())`

const JSON_CALL = `{
  "method": "tools/call",
  "params": {
    "name": "accounts.list",
    "arguments": { "limit": 20 }
  }
}`

const TERMINAL_BUILD = `$ cargo build --release
   Compiling core v0.1.0
   Compiling sync v0.1.0
   Compiling app v0.1.0
    Finished release in 12.4s
$ cargo test --workspace
test merge_is_commutative ... ok
test offline_then_online ... ok
test result: ok.`

const TERMINAL_GIT = `$ git status --short
 M src/sync.rs
 M src/ledger.rs
$ git commit -m "fix: surface the real error"
[main a41f9c2] 2 files changed
$ git push
   7be02d1..a41f9c2  main -> main`

const DIFF = `@@ -12,7 +12,9 @@ fn load(path: &Path)
     let path = path.canonicalize()?;
-    let raw = fs::read(path).unwrap();
+    let raw = fs::read(&path)
+        .with_context(|| path.display())?;
     parse(&raw)
 }
@@ -31,6 +33,6 @@ fn parse(raw: &[u8])
-    todo!()
+    Doc::from_bytes(raw)`

const COMMITS = [
  'fix: surface the real error',
  'feat: offline-first sync',
  'chore: pin the toolchain',
  'docs: permissions model',
  'refactor: one clock, not two',
  'test: merge is commutative',
] as const

const KEYWORDS = new Set([
  'pub',
  'struct',
  'impl',
  'fn',
  'let',
  'mut',
  'for',
  'in',
  'match',
  'if',
  'async',
  'await',
  'const',
  'export',
  'function',
  'return',
  'of',
  'self',
  'Some',
  'Ok',
])

// --- Drawing helpers ------------------------------------------------------

function fill(ctx: CanvasRenderingContext2D, colour: string, w: number, h: number) {
  ctx.fillStyle = colour
  // Overdraw into the gutter so neighbouring cells never show at the edges.
  ctx.fillRect(-GUTTER / 2, -GUTTER / 2, w + GUTTER, h + GUTTER)
}

/** Window chrome: three dots and a file name. Returns the y where content starts. */
function chrome(ctx: CanvasRenderingContext2D, w: number, title: string, c: AtlasContent) {
  ctx.fillStyle = 'rgb(255 255 255 / 6%)'
  ctx.fillRect(0, 0, w, 22)
  const dots = [c.palette.tan, c.palette.signal, c.palette.sky]
  dots.forEach((dot, i) => {
    ctx.fillStyle = dot
    ctx.beginPath()
    ctx.arc(12 + i * 10, 11, 2.6, 0, Math.PI * 2)
    ctx.fill()
  })
  ctx.font = `500 9px ${c.mono}`
  ctx.fillStyle = 'rgb(255 255 255 / 55%)'
  ctx.textBaseline = 'middle'
  ctx.fillText(title, 46, 11.5)
  return 34
}

/** Syntax-coloured code, one token at a time on the mono grid. */
function code(
  ctx: CanvasRenderingContext2D,
  source: string,
  x: number,
  y: number,
  size: number,
  c: AtlasContent,
  gutter = true,
) {
  const p = c.palette
  const lineHeight = Math.round(size * 1.55)
  ctx.font = `400 ${size}px ${c.mono}`
  ctx.textBaseline = 'alphabetic'
  const advance = ctx.measureText('M').width
  source.split('\n').forEach((line, row) => {
    const baseline = y + row * lineHeight + size
    let column = 0
    if (gutter) {
      ctx.fillStyle = 'rgb(255 255 255 / 22%)'
      ctx.fillText(String(row + 1).padStart(2, ' '), x, baseline)
      column = 4
    }
    const comment = line.indexOf('//')
    const tokens = line.match(/"[^"]*"|'[^']*'|[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|\s+|./g) ?? []
    let offset = 0
    for (const token of tokens) {
      let colour = 'rgb(255 255 255 / 82%)'
      if (comment >= 0 && offset >= comment) colour = 'rgb(255 255 255 / 34%)'
      else if (token.startsWith('"') || token.startsWith("'")) colour = p.tan
      else if (KEYWORDS.has(token)) colour = p.signal
      else if (/^[A-Z]/.test(token)) colour = p.sky
      else if (/^\d/.test(token)) colour = p.tan
      else if (/^[^\w\s]$/.test(token)) colour = 'rgb(255 255 255 / 50%)'
      ctx.fillStyle = colour
      ctx.fillText(token, x + column * advance, baseline)
      column += token.length
      offset += token.length
    }
  })
}

/** Plain mono lines with a per-line colour rule. */
function lines(
  ctx: CanvasRenderingContext2D,
  source: string,
  x: number,
  y: number,
  size: number,
  mono: string,
  colour: (line: string) => string,
) {
  const lineHeight = Math.round(size * 1.6)
  ctx.font = `400 ${size}px ${mono}`
  ctx.textBaseline = 'alphabetic'
  source.split('\n').forEach((line, row) => {
    ctx.fillStyle = colour(line)
    ctx.fillText(line, x, y + row * lineHeight + size)
  })
}

/** Word-wraps `text` to `width` with the current font and returns the lines. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const out: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > width) {
      out.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) out.push(line)
  return out
}

/** Grey bars standing in for body copy. */
function greeking(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  rows: number,
  rng: Rng,
  colour: string,
  pitch = 7,
) {
  ctx.fillStyle = colour
  for (let i = 0; i < rows; i++) {
    const last = i === rows - 1
    ctx.fillRect(x, y + i * pitch, width * (last ? 0.3 + rng() * 0.4 : 0.82 + rng() * 0.18), 2)
  }
}

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  mono: string,
  colour: string,
) {
  ctx.font = `500 ${size}px ${mono}`
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = colour
  ctx.fillText(text.toUpperCase(), x, y)
}

// --- Designs ----------------------------------------------------------------

function plateSheet(variant: number): Design {
  return {
    kind: 'plate',
    w: 384,
    h: 384,
    draw(ctx, w, h, c) {
      const rng = createRng(101 + variant * 17)
      fill(ctx, '#77777c', w, h)
      // Brushed grain: faint horizontal streaks.
      for (let i = 0; i < 900; i++) {
        const y = rng() * h
        ctx.fillStyle = rng() > 0.5 ? 'rgb(255 255 255 / 3.5%)' : 'rgb(0 0 0 / 5%)'
        ctx.fillRect(rng() * w - 40, y, 30 + rng() * 140, 1)
      }
      // Panel seams.
      ctx.strokeStyle = 'rgb(0 0 0 / 55%)'
      ctx.lineWidth = 1.5
      const seams = 2 + variant
      for (let i = 0; i < seams; i++) {
        const vertical = rng() > 0.5
        const at = Math.round((0.15 + rng() * 0.7) * (vertical ? w : h)) + 0.5
        ctx.beginPath()
        if (vertical) {
          ctx.moveTo(at, 0)
          ctx.lineTo(at, h)
        } else {
          ctx.moveTo(0, at)
          ctx.lineTo(w, at)
        }
        ctx.stroke()
      }
      // Fasteners.
      for (let i = 0; i < 9; i++) {
        const x = 16 + rng() * (w - 32)
        const y = 16 + rng() * (h - 32)
        ctx.fillStyle = 'rgb(0 0 0 / 55%)'
        ctx.beginPath()
        ctx.arc(x, y, 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = 'rgb(255 255 255 / 20%)'
        ctx.beginPath()
        ctx.arc(x - 0.6, y - 0.6, 1.4, 0, Math.PI * 2)
        ctx.fill()
      }
      // Vent slots.
      for (let block = 0; block < 2; block++) {
        const x = 20 + rng() * (w - 110)
        const y = 20 + rng() * (h - 70)
        ctx.fillStyle = 'rgb(0 0 0 / 60%)'
        for (let i = 0; i < 6; i++) ctx.fillRect(x, y + i * 6, 64, 2.5)
      }
      // Recessed panel.
      const rx = 24 + rng() * (w - 150)
      const ry = 24 + rng() * (h - 120)
      ctx.fillStyle = 'rgb(0 0 0 / 22%)'
      ctx.fillRect(rx, ry, 100, 64)
      ctx.strokeStyle = 'rgb(255 255 255 / 10%)'
      ctx.lineWidth = 1
      ctx.strokeRect(rx + 0.5, ry + 0.5, 100, 64)
      // Stencilled part numbers and a status light.
      const marks = ['LH-01', 'RS / TS', 'UNIT 04', 'LOCAL', 'MCP', 'A-17', 'SYNC', 'N 51.5']
      for (let i = 0; i < 5; i++) {
        const text = marks[Math.floor(rng() * marks.length)] ?? 'LH-01'
        const size = rng() > 0.7 ? 20 : 9
        ctx.font = `${size > 12 ? 700 : 500} ${size}px ${c.mono}`
        ctx.textBaseline = 'alphabetic'
        ctx.fillStyle = `rgb(255 255 255 / ${size > 12 ? 38 : 55}%)`
        ctx.fillText(text, 14 + rng() * (w - 110), 24 + rng() * (h - 40))
      }
      const accents = [c.palette.signal, c.palette.tan, c.palette.sky]
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = accents[(i + variant) % 3] ?? c.palette.signal
        ctx.fillRect(12 + rng() * (w - 40), 12 + rng() * (h - 24), 14, 3)
      }
    },
  }
}

function codeScreen(title: string, source: string, w: number, h: number, size = 8.5): Design {
  return {
    kind: 'screen',
    w,
    h,
    draw(ctx, cw, ch, c) {
      fill(ctx, c.palette.inkDeep, cw, ch)
      const top = chrome(ctx, cw, title, c)
      code(ctx, source, 10, top - 6, size, c)
    },
  }
}

function terminal(source: string, w: number, h: number): Design {
  return {
    kind: 'screen',
    w,
    h,
    draw(ctx, cw, ch, c) {
      fill(ctx, '#121214', cw, ch)
      const top = chrome(ctx, cw, 'zsh', c)
      lines(ctx, source, 10, top - 6, 8.5, c.mono, (line) =>
        line.startsWith('$')
          ? c.palette.signal
          : /ok\.?$|Finished/.test(line)
            ? c.palette.sky
            : 'rgb(255 255 255 / 66%)',
      )
    },
  }
}

const diffScreen: Design = {
  kind: 'screen',
  w: 304,
  h: 192,
  draw(ctx, w, h, c) {
    fill(ctx, c.palette.inkDeep, w, h)
    const top = chrome(ctx, w, 'load.rs', c)
    const size = 8.5
    const lineHeight = Math.round(size * 1.6)
    DIFF.split('\n').forEach((line, row) => {
      const y = top - 6 + row * lineHeight
      if (line.startsWith('+') || line.startsWith('-')) {
        ctx.fillStyle = line.startsWith('+') ? 'rgb(159 182 214 / 16%)' : 'rgb(214 168 120 / 16%)'
        ctx.fillRect(0, y + 1, w, lineHeight)
      }
    })
    lines(ctx, DIFF, 10, top - 6, size, c.mono, (line) =>
      line.startsWith('@@')
        ? c.palette.signal
        : line.startsWith('+')
          ? c.palette.sky
          : line.startsWith('-')
            ? c.palette.tan
            : 'rgb(255 255 255 / 60%)',
    )
  },
}

const commitGraph: Design = {
  kind: 'screen',
  w: 224,
  h: 272,
  draw(ctx, w, h, c) {
    fill(ctx, c.palette.inkDeep, w, h)
    const top = chrome(ctx, w, 'git log', c)
    const rng = createRng(77)
    const lanes = [22, 38]
    ctx.lineWidth = 1.5
    COMMITS.forEach((message, i) => {
      const y = top + 10 + i * 36
      const lane = i % 3 === 1 ? 1 : 0
      const x = lanes[lane] ?? 22
      ctx.strokeStyle = lane ? c.palette.tan : c.palette.signal
      ctx.beginPath()
      ctx.moveTo(lanes[0] ?? 22, y - 36)
      ctx.lineTo(lanes[0] ?? 22, y)
      if (lane) {
        ctx.moveTo(lanes[0] ?? 22, y - 30)
        ctx.bezierCurveTo(lanes[0] ?? 22, y - 12, x, y - 18, x, y)
      }
      ctx.stroke()
      ctx.fillStyle = lane ? c.palette.tan : c.palette.signal
      ctx.beginPath()
      ctx.arc(x, y, 3.6, 0, Math.PI * 2)
      ctx.fill()
      const hash = Math.floor(rng() * 0xfffffff)
        .toString(16)
        .padStart(7, '0')
      ctx.font = `500 8.5px ${c.mono}`
      ctx.fillStyle = 'rgb(255 255 255 / 40%)'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(hash, 54, y - 3)
      ctx.fillStyle = 'rgb(255 255 255 / 85%)'
      ctx.fillText(message, 54, y + 9)
    })
  },
}

function glyphScreen(glyph: string, caption: string, accent: keyof Palette): Design {
  return {
    kind: 'screen',
    w: 208,
    h: 208,
    weight: 0.3,
    draw(ctx, w, h, c) {
      fill(ctx, c.palette.inkDeep, w, h)
      ctx.font = `700 ${glyph.length > 2 ? 62 : 92}px ${c.mono}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = c.palette[accent]
      ctx.fillText(glyph, w / 2, h / 2 - 6)
      ctx.textAlign = 'left'
      label(ctx, caption, 12, h - 14, 9, c.mono, 'rgb(255 255 255 / 55%)')
      ctx.fillStyle = c.palette[accent]
      ctx.fillRect(12, 12, 18, 3)
    },
  }
}

const meterScreen: Design = {
  kind: 'screen',
  w: 304,
  h: 160,
  draw(ctx, w, h, c) {
    fill(ctx, '#121214', w, h)
    const rng = createRng(31)
    label(ctx, 'Frame time', 12, 20, 9, c.mono, 'rgb(255 255 255 / 55%)')
    label(ctx, '16.6 ms', w - 60, 20, 9, c.mono, c.palette.sky)
    // Sparkline.
    ctx.strokeStyle = c.palette.signal
    ctx.lineWidth = 1.5
    ctx.beginPath()
    let y = 70
    for (let x = 12; x <= w - 12; x += 6) {
      y = Math.min(96, Math.max(40, y + (rng() - 0.5) * 22))
      if (x === 12) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    // Meters.
    const rows = ['cpu', 'mem', 'io']
    rows.forEach((name, i) => {
      const top = 112 + i * 14
      label(ctx, name, 12, top + 7, 8, c.mono, 'rgb(255 255 255 / 50%)')
      ctx.fillStyle = 'rgb(255 255 255 / 10%)'
      ctx.fillRect(44, top, w - 56, 6)
      ctx.fillStyle = [c.palette.tan, c.palette.signal, c.palette.sky][i] ?? c.palette.tan
      ctx.fillRect(44, top, (w - 56) * (0.25 + rng() * 0.6), 6)
    })
  },
}

const hexScreen: Design = {
  kind: 'screen',
  w: 224,
  h: 272,
  draw(ctx, w, h, c) {
    fill(ctx, c.palette.inkDeep, w, h)
    const rng = createRng(909)
    ctx.font = `400 8.5px ${c.mono}`
    ctx.textBaseline = 'alphabetic'
    for (let row = 0; row < 18; row++) {
      const y = 22 + row * 14
      ctx.fillStyle = 'rgb(255 255 255 / 30%)'
      ctx.fillText((row * 16).toString(16).padStart(4, '0'), 10, y)
      for (let col = 0; col < 8; col++) {
        const byte = Math.floor(rng() * 256)
        ctx.fillStyle =
          byte > 232 ? c.palette.tan : byte < 20 ? c.palette.signal : 'rgb(255 255 255 / 70%)'
        ctx.fillText(byte.toString(16).padStart(2, '0'), 44 + col * 21, y)
      }
    }
  },
}

/** Paper card with one of the site's statements set large. */
function noteCard(index: number, tone: 'paper' | 'white', w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(500 + index)
      fill(ctx, tone === 'paper' ? p.paper : p.white, cw, ch)
      label(ctx, `Note ${String(index + 1).padStart(3, '0')}`, 14, 22, 9, c.mono, p.stone)
      ctx.fillStyle = p.ink
      ctx.fillRect(cw - 26, 14, 12, 12)
      const text = c.notes[index % Math.max(1, c.notes.length)] ?? ''
      const size = cw > 250 ? 23 : 20
      ctx.font = `700 ${size}px ${c.sans}`
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = p.ink
      const wrapped = wrap(ctx, text, cw - 28)
      wrapped.forEach((line, i) => ctx.fillText(line, 14, 56 + i * (size + 3)))
      const below = 56 + wrapped.length * (size + 3)
      if (ch - below > 30) {
        greeking(
          ctx,
          14,
          below + 4,
          cw - 28,
          Math.floor((ch - below - 20) / 7),
          rng,
          'rgb(35 35 35 / 30%)',
        )
      }
    },
  }
}

function readmeCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(12)
      fill(ctx, p.white, cw, ch)
      label(ctx, 'readme.md', 14, 22, 9, c.mono, p.stone)
      ctx.font = `700 26px ${c.sans}`
      ctx.fillStyle = p.ink
      ctx.fillText('Getting started', 14, 58)
      greeking(ctx, 14, 72, cw - 28, 4, rng, 'rgb(35 35 35 / 32%)')
      // A fenced code block.
      ctx.fillStyle = p.ink
      ctx.fillRect(14, 108, cw - 28, 44)
      lines(ctx, 'npm install\nnpm run dev', 22, 114, 9, c.mono, () => p.paper)
      ctx.font = `700 15px ${c.sans}`
      ctx.fillStyle = p.ink
      ctx.fillText('Scripts', 14, 178)
      greeking(ctx, 14, 190, cw - 28, Math.floor((ch - 200) / 7), rng, 'rgb(35 35 35 / 32%)')
    },
  }
}

function specCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      fill(ctx, p.paper, cw, ch)
      label(ctx, 'Build', 14, 22, 9, c.mono, p.stone)
      const rows: [string, string][] = [
        ['fmt', 'ok'],
        ['lint', 'ok'],
        ['types', 'ok'],
        ['test', 'ok'],
        ['bundle', 'ok'],
        ['ship', '--'],
      ]
      ctx.font = `500 10px ${c.mono}`
      ctx.textBaseline = 'alphabetic'
      rows.forEach(([name, value], i) => {
        const y = 48 + i * 19
        ctx.fillStyle = p.ink
        ctx.fillText(name.toUpperCase(), 14, y)
        const valueWidth = ctx.measureText(value.toUpperCase()).width
        ctx.fillText(value.toUpperCase(), cw - 14 - valueWidth, y)
        ctx.fillStyle = 'rgb(35 35 35 / 30%)'
        const from = 14 + ctx.measureText(name.toUpperCase()).width + 6
        for (let x = from; x < cw - 20 - valueWidth; x += 4) ctx.fillRect(x, y - 2, 1.5, 1.5)
      })
      ctx.fillStyle = p.ink
      ctx.fillRect(14, ch - 30, cw - 28, 1)
      label(ctx, 'Total', 14, ch - 12, 10, c.mono, p.ink)
    },
  }
}

function wireframeCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      fill(ctx, p.white, cw, ch)
      ctx.strokeStyle = 'rgb(35 35 35 / 55%)'
      ctx.lineWidth = 1
      ctx.strokeRect(12.5, 12.5, cw - 25, 18)
      ctx.fillStyle = p.ink
      ctx.fillRect(18, 18, 22, 7)
      ctx.fillStyle = 'rgb(35 35 35 / 30%)'
      for (let i = 0; i < 3; i++) ctx.fillRect(cw - 40 - i * 26, 19, 18, 5)
      // Sidebar and content blocks.
      ctx.strokeRect(12.5, 38.5, 54, ch - 51)
      for (let i = 0; i < 6; i++) ctx.fillRect(19, 48 + i * 13, 26 + ((i * 7) % 14), 4)
      ctx.fillStyle = p.paperDeep
      ctx.fillRect(74, 39, cw - 87, (ch - 51) * 0.52)
      ctx.strokeRect(74.5, 38.5, cw - 87, (ch - 51) * 0.52)
      ctx.beginPath()
      ctx.moveTo(74.5, 38.5)
      ctx.lineTo(cw - 12.5, 38.5 + (ch - 51) * 0.52)
      ctx.moveTo(cw - 12.5, 38.5)
      ctx.lineTo(74.5, 38.5 + (ch - 51) * 0.52)
      ctx.stroke()
      const below = 46 + (ch - 51) * 0.52
      ctx.fillStyle = 'rgb(35 35 35 / 30%)'
      for (let i = 0; i < 4 && below + i * 8 < ch - 20; i++) {
        ctx.fillRect(74, below + i * 8, (cw - 87) * (i === 3 ? 0.45 : 0.95), 3)
      }
      ctx.fillStyle = p.signal
      ctx.fillRect(cw - 54, ch - 26, 40, 12)
    },
  }
}

function chartCard(w: number, h: number, seed = 64): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(seed)
      fill(ctx, p.paper, cw, ch)
      label(ctx, 'Fig. 02', 14, 22, 9, c.mono, p.stone)
      ctx.font = `700 34px ${c.sans}`
      ctx.fillStyle = p.ink
      ctx.fillText('Trend', 14, 62)
      const left = 14
      const bottom = ch - 22
      const top = 80
      ctx.fillStyle = 'rgb(35 35 35 / 14%)'
      for (let i = 0; i <= 3; i++) ctx.fillRect(left, top + ((bottom - top) * i) / 3, cw - 28, 1)
      const bars = Math.floor((cw - 28) / 12)
      for (let i = 0; i < bars; i++) {
        const value = 0.2 + rng() * 0.75
        ctx.fillStyle = i === bars - 3 ? p.signal : p.ink
        ctx.fillRect(left + i * 12, bottom - (bottom - top) * value, 8, (bottom - top) * value)
      }
    },
  }
}

function swatchCard(colour: keyof Palette, word: string, w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    weight: 0.5,
    draw(ctx, cw, ch, c) {
      fill(ctx, c.palette[colour], cw, ch)
      label(ctx, word, 12, ch - 14, 10, c.mono, c.palette.ink)
      ctx.fillStyle = c.palette.ink
      ctx.fillRect(12, 12, 10, 10)
    },
  }
}

function indexCard(text: string, caption: string, w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    weight: 0.2,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      fill(ctx, p.paperDeep, cw, ch)
      ctx.font = `500 ${Math.round(ch * 0.46)}px ${c.sans}`
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = p.ink
      ctx.fillText(text, 12, ch * 0.62)
      label(ctx, caption, 14, ch - 14, 9, c.mono, p.stone)
    },
  }
}

/** A paper card carrying a dark "screenshot" block, like a printed contact sheet. */
function plateCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(7)
      fill(ctx, p.white, cw, ch)
      const blockH = Math.round(ch * 0.5)
      const gradient = ctx.createLinearGradient(12, 12, cw - 12, 12 + blockH)
      gradient.addColorStop(0, p.ink)
      gradient.addColorStop(0.6, '#4a4868')
      gradient.addColorStop(1, p.signal)
      ctx.fillStyle = gradient
      ctx.fillRect(12, 12, cw - 24, blockH)
      ctx.fillStyle = 'rgb(255 255 255 / 80%)'
      ctx.beginPath()
      ctx.arc(cw * 0.62, 12 + blockH * 0.55, blockH * 0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = `700 16px ${c.sans}`
      ctx.fillStyle = p.ink
      ctx.textBaseline = 'alphabetic'
      ctx.fillText('Fig. 04', 12, blockH + 36)
      greeking(
        ctx,
        12,
        blockH + 46,
        cw - 24,
        Math.floor((ch - blockH - 56) / 7),
        rng,
        'rgb(35 35 35 / 30%)',
      )
    },
  }
}

function heatmapCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(365)
      fill(ctx, p.white, cw, ch)
      label(ctx, 'Commits', 14, 22, 9, c.mono, p.stone)
      const cell = 9
      const columns = Math.floor((cw - 28) / (cell + 2))
      const rows = Math.floor((ch - 50) / (cell + 2))
      for (let col = 0; col < columns; col++) {
        for (let row = 0; row < rows; row++) {
          const level = rng() ** 2
          ctx.fillStyle =
            level > 0.72 ? p.ink : level > 0.4 ? p.signal : level > 0.15 ? p.stone : p.paperDeep
          ctx.globalAlpha = level > 0.15 && level <= 0.4 ? 0.45 : 1
          ctx.fillRect(14 + col * (cell + 2), 34 + row * (cell + 2), cell, cell)
        }
      }
      ctx.globalAlpha = 1
    },
  }
}

function diagramCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      fill(ctx, p.paper, cw, ch)
      label(ctx, 'Fig. 01', 14, 22, 9, c.mono, p.stone)
      const boxes: [number, number, string, boolean][] = [
        [0.08, 0.3, 'client', false],
        [0.38, 0.3, 'server', true],
        [0.68, 0.3, 'tools', false],
        [0.38, 0.66, 'store', false],
      ]
      const bw = cw * 0.24
      const bh = ch * 0.2
      ctx.strokeStyle = p.ink
      ctx.lineWidth = 1.2
      ctx.font = `500 9px ${c.mono}`
      ctx.textBaseline = 'middle'
      for (const [fx, fy, name, solid] of boxes) {
        const x = Math.round(fx * cw) + 0.5
        const y = Math.round(fy * ch) + 0.5
        ctx.fillStyle = solid ? p.ink : p.white
        ctx.fillRect(x, y, bw, bh)
        ctx.strokeRect(x, y, bw, bh)
        ctx.fillStyle = solid ? p.paper : p.ink
        ctx.fillText(name.toUpperCase(), x + 7, y + bh / 2)
      }
      // Connectors.
      ctx.beginPath()
      ctx.moveTo(cw * 0.32, ch * 0.4)
      ctx.lineTo(cw * 0.38, ch * 0.4)
      ctx.moveTo(cw * 0.62, ch * 0.4)
      ctx.lineTo(cw * 0.68, ch * 0.4)
      ctx.moveTo(cw * 0.5, ch * 0.5)
      ctx.lineTo(cw * 0.5, ch * 0.66)
      ctx.stroke()
      ctx.fillStyle = p.signal
      ctx.fillRect(cw * 0.5 - 3, ch * 0.58 - 3, 6, 6)
    },
  }
}

function specimenCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    weight: 0.2,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      fill(ctx, p.paperDeep, cw, ch)
      label(ctx, 'Type', 14, 22, 9, c.mono, p.stone)
      ctx.font = `700 ${Math.round(ch * 0.42)}px ${c.sans}`
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = p.ink
      ctx.fillText('Aa', 12, ch * 0.62)
      const sizes = [15, 12, 10, 8]
      let y = ch * 0.62 + 20
      for (const size of sizes) {
        if (y > ch - 8) break
        ctx.font = `500 ${size}px ${c.sans}`
        ctx.fillText('Local-first software', 14, y)
        y += size + 5
      }
    },
  }
}

function checklistCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(23)
      fill(ctx, p.white, cw, ch)
      label(ctx, 'Before release', 14, 22, 9, c.mono, p.stone)
      ctx.lineWidth = 1.2
      for (let i = 0; 44 + i * 22 < ch - 14; i++) {
        const y = 38 + i * 22
        const done = i < 4
        ctx.strokeStyle = p.ink
        ctx.strokeRect(14.5, y + 0.5, 11, 11)
        if (done) {
          ctx.fillStyle = p.ink
          ctx.fillRect(17, y + 3, 6, 6)
        }
        ctx.fillStyle = done ? 'rgb(35 35 35 / 28%)' : 'rgb(35 35 35 / 62%)'
        ctx.fillRect(34, y + 4, (cw - 52) * (0.45 + rng() * 0.55), 3)
      }
    },
  }
}

function receiptCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(88)
      fill(ctx, p.white, cw, ch)
      ctx.font = `700 11px ${c.mono}`
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = p.ink
      ctx.fillText('AGENT RUN', 12, 24)
      ctx.fillRect(12, 32, cw - 24, 1)
      ctx.font = `400 8.5px ${c.mono}`
      for (let i = 0; 48 + i * 15 < ch - 44; i++) {
        const y = 48 + i * 15
        ctx.fillStyle = 'rgb(35 35 35 / 45%)'
        ctx.fillRect(12, y - 4, (cw - 60) * (0.4 + rng() * 0.6), 2.5)
        ctx.fillStyle = p.ink
        ctx.fillRect(cw - 30, y - 4, 18, 2.5)
      }
      ctx.fillStyle = p.ink
      for (let x = 12; x < cw - 12; x += 5) ctx.fillRect(x, ch - 36, 3, 1)
      // Barcode.
      let x = 12
      while (x < cw - 14) {
        const bar = 1 + Math.floor(rng() * 3)
        ctx.fillRect(x, ch - 26, bar, 14)
        x += bar + 1 + Math.floor(rng() * 2)
      }
    },
  }
}

function tableCard(w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      const rng = createRng(40)
      fill(ctx, p.paper, cw, ch)
      const rowHeight = 17
      const columns = [0, 0.42, 0.66, 0.84]
      ctx.fillStyle = p.ink
      ctx.fillRect(12, 14, cw - 24, rowHeight)
      for (let row = 0; 14 + row * rowHeight < ch - 20; row++) {
        const y = 14 + row * rowHeight
        ctx.fillStyle = 'rgb(35 35 35 / 16%)'
        ctx.fillRect(12, y + rowHeight, cw - 24, 1)
        columns.forEach((start, col) => {
          ctx.fillStyle = row === 0 ? p.paper : col === 3 && rng() > 0.6 ? p.signal : p.ink
          ctx.globalAlpha = row === 0 ? 0.9 : 0.5
          const span = (cw - 24) * ((columns[col + 1] ?? 1) - start)
          ctx.fillRect(18 + start * (cw - 24), y + 7, span * (0.35 + rng() * 0.4), 3)
        })
        ctx.globalAlpha = 1
      }
    },
  }
}

function printoutCard(source: string, w: number, h: number): Design {
  return {
    kind: 'paper',
    w,
    h,
    draw(ctx, cw, ch, c) {
      const p = c.palette
      fill(ctx, p.white, cw, ch)
      ctx.fillStyle = p.paperDeep
      ctx.fillRect(0, 0, 26, ch)
      lines(ctx, source, 34, 12, 8.5, c.mono, (line) =>
        line.trimStart().startsWith('//') ? p.stone : p.ink,
      )
      ctx.font = `400 8.5px ${c.mono}`
      ctx.fillStyle = p.stone
      source.split('\n').forEach((_, row) => ctx.fillText(String(row + 1), 8, 12 + row * 14 + 8.5))
    },
  }
}

function fileTree(w: number, h: number): Design {
  return {
    kind: 'screen',
    w,
    h,
    draw(ctx, cw, ch, c) {
      fill(ctx, '#121214', cw, ch)
      const top = chrome(ctx, cw, 'explorer', c)
      const entries: [number, string, boolean][] = [
        [0, 'src', true],
        [1, 'ledger', true],
        [2, 'clock.rs', false],
        [2, 'merge.rs', false],
        [2, 'mod.rs', false],
        [1, 'sync', true],
        [2, 'outbox.rs', false],
        [2, 'peer.rs', false],
        [1, 'tools.rs', false],
        [1, 'main.rs', false],
        [0, 'tests', true],
        [0, 'Cargo.toml', false],
        [0, 'README.md', false],
      ]
      ctx.font = `400 9px ${c.mono}`
      ctx.textBaseline = 'alphabetic'
      entries.forEach(([depth, name, folder], i) => {
        const y = top + 4 + i * 15
        if (y > ch - 6) return
        const x = 12 + depth * 12
        ctx.fillStyle = folder ? c.palette.signal : 'rgb(255 255 255 / 30%)'
        ctx.fillRect(x, y - 6, folder ? 7 : 5, folder ? 5 : 6)
        ctx.fillStyle = i === 3 ? c.palette.tan : `rgb(255 255 255 / ${folder ? 88 : 66}%)`
        ctx.fillText(name, x + 12, y)
        if (i === 3) {
          ctx.fillStyle = 'rgb(255 255 255 / 7%)'
          ctx.fillRect(0, y - 10, cw, 14)
        }
      })
    },
  }
}

function graphScreen(w: number, h: number): Design {
  return {
    kind: 'screen',
    w,
    h,
    draw(ctx, cw, ch, c) {
      fill(ctx, c.palette.inkDeep, cw, ch)
      const rng = createRng(4242)
      const nodes = Array.from({ length: 13 }, () => ({
        x: 18 + rng() * (cw - 36),
        y: 18 + rng() * (ch - 36),
      }))
      ctx.strokeStyle = 'rgb(255 255 255 / 22%)'
      ctx.lineWidth = 1
      nodes.forEach((node, i) => {
        // Each node links to the neighbours within reach.
        nodes.forEach((other, j) => {
          if (j <= i || Math.hypot(other.x - node.x, other.y - node.y) > cw * 0.3) return
          ctx.beginPath()
          ctx.moveTo(node.x, node.y)
          ctx.lineTo(other.x, other.y)
          ctx.stroke()
        })
      })
      nodes.forEach((node, i) => {
        ctx.fillStyle =
          [c.palette.signal, c.palette.tan, c.palette.sky, c.palette.paper][i % 4] ?? ''
        ctx.beginPath()
        ctx.arc(node.x, node.y, i % 5 === 0 ? 5.5 : 3.2, 0, Math.PI * 2)
        ctx.fill()
      })
    },
  }
}

function pipelineScreen(w: number, h: number): Design {
  return {
    kind: 'screen',
    w,
    h,
    draw(ctx, cw, ch, c) {
      fill(ctx, '#121214', cw, ch)
      const top = chrome(ctx, cw, 'checks', c)
      const steps = ['format', 'lint', 'types', 'build', 'test']
      steps.forEach((step, i) => {
        const y = top + 6 + i * 22
        if (y > ch - 8) return
        ctx.fillStyle = i < 4 ? c.palette.sky : c.palette.tan
        ctx.beginPath()
        ctx.arc(18, y - 3, 4, 0, Math.PI * 2)
        ctx.fill()
        label(ctx, step, 32, y, 9, c.mono, 'rgb(255 255 255 / 80%)')
        ctx.fillStyle = 'rgb(255 255 255 / 10%)'
        ctx.fillRect(96, y - 6, cw - 110, 5)
        ctx.fillStyle = i < 4 ? c.palette.sky : c.palette.tan
        ctx.fillRect(96, y - 6, (cw - 110) * (i < 4 ? 1 : 0.55), 5)
      })
    },
  }
}

function waveScreen(w: number, h: number): Design {
  return {
    kind: 'screen',
    w,
    h,
    draw(ctx, cw, ch, c) {
      fill(ctx, c.palette.inkDeep, cw, ch)
      const rng = createRng(1717)
      label(ctx, 'Signal', 12, 20, 9, c.mono, 'rgb(255 255 255 / 55%)')
      const mid = ch / 2 + 8
      for (let x = 12; x < cw - 12; x += 4) {
        const envelope = Math.sin(((x - 12) / (cw - 24)) * Math.PI)
        const amplitude = (0.15 + rng() * 0.85) * envelope * (ch * 0.32)
        ctx.fillStyle = x % 28 < 4 ? c.palette.tan : c.palette.signal
        ctx.fillRect(x, mid - amplitude, 2, amplitude * 2)
      }
    },
  }
}

const DESIGNS: readonly Design[] = [
  plateSheet(0),
  plateSheet(1),
  plateSheet(2),
  plateSheet(3),
  // Screens.
  codeScreen('ledger.rs', RUST_LEDGER, 304, 208),
  codeScreen('tools.rs', RUST_TOOL, 304, 192),
  codeScreen('merge.rs', RUST_MERGE, 304, 192),
  codeScreen('sync.ts', TS_SYNC, 304, 160),
  codeScreen('server.ts', TS_SERVER, 304, 160),
  codeScreen('request.json', JSON_CALL, 224, 160),
  terminal(TERMINAL_BUILD, 304, 192),
  terminal(TERMINAL_GIT, 304, 160),
  diffScreen,
  commitGraph,
  hexScreen,
  meterScreen,
  glyphScreen('{ }', 'scope', 'signal'),
  glyphScreen('=>', 'closure', 'tan'),
  glyphScreen('&mut', 'borrow', 'sky'),
  glyphScreen('fn', 'function', 'paper'),
  // Paper.
  noteCard(0, 'paper', 288, 208),
  noteCard(1, 'white', 224, 272),
  noteCard(2, 'paper', 224, 272),
  noteCard(3, 'white', 288, 208),
  noteCard(4, 'paper', 288, 176),
  noteCard(5, 'white', 224, 224),
  readmeCard(224, 288),
  specCard(208, 224),
  wireframeCard(288, 208),
  wireframeCard(224, 272),
  chartCard(288, 208),
  plateCard(224, 288),
  plateCard(288, 240),
  swatchCard('tan', 'Tan', 160, 160),
  swatchCard('signal', 'Signal', 208, 128),
  swatchCard('sky', 'Sky', 144, 192),
  swatchCard('white', 'Blank', 208, 144),
  swatchCard('paperDeep', 'Stock', 144, 144),
  indexCard('001', 'Index', 256, 160),
  indexCard('v0.1', 'Version', 256, 160),
  indexCard('Rs', 'Rust', 176, 176),
  indexCard('Ts', 'TypeScript', 176, 176),
  heatmapCard(288, 144),
  diagramCard(288, 192),
  specimenCard(208, 256),
  checklistCard(208, 240),
  receiptCard(160, 288),
  tableCard(288, 192),
  printoutCard(TS_SYNC, 304, 144),
  printoutCard(RUST_MERGE, 304, 176),
  fileTree(192, 256),
  graphScreen(256, 192),
  pipelineScreen(256, 160),
  waveScreen(288, 128),
]

/** Shelf-packs the designs. Deterministic, so the layout can be built before drawing. */
function pack(): AtlasCell[] {
  let x = GUTTER
  let y = GUTTER
  let shelf = 0
  // Tallest first keeps the shelves tight; the order of the cells still follows DESIGNS.
  const order: { design: Design; index: number }[] = []
  DESIGNS.forEach((design, index) => {
    const at = order.findIndex((entry) => entry.design.h < design.h)
    order.splice(at < 0 ? order.length : at, 0, { design, index })
  })
  const placed: AtlasCell[] = []
  for (const { design, index } of order) {
    if (x + design.w + GUTTER > ATLAS_SIZE) {
      x = GUTTER
      y += shelf + GUTTER
      shelf = 0
    }
    placed[index] = {
      kind: design.kind,
      x,
      y,
      w: design.w,
      h: design.h,
      weight: design.weight ?? 1,
    }
    x += design.w + GUTTER
    shelf = Math.max(shelf, design.h)
  }
  if (y + shelf > ATLAS_SIZE) throw new Error('HeadScene: atlas designs overflow the texture')
  return placed
}

export const ATLAS_CELLS: readonly AtlasCell[] = pack()

export function drawAtlas(content: AtlasContent): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_SIZE
  canvas.height = ATLAS_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.fillStyle = content.palette.inkDeep
  ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE)
  DESIGNS.forEach((design, i) => {
    const cell = ATLAS_CELLS[i]
    if (!cell) return
    ctx.save()
    ctx.translate(cell.x, cell.y)
    ctx.beginPath()
    ctx.rect(-GUTTER / 2, -GUTTER / 2, cell.w + GUTTER, cell.h + GUTTER)
    ctx.clip()
    ctx.textAlign = 'left'
    design.draw(ctx, cell.w, cell.h, content)
    ctx.restore()
  })
  return canvas
}
