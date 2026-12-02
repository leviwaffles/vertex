// Settings › Background › Wallpaper: shapes, your image, a drifting gradient or a solid color.
import { h } from '../../common/dom'
import { vx } from '../../common/vx'
import { SOLID_NAMES, solidFill } from '@shared/wallpaper'
import { resolveTheme } from '@shared/theme'
import type { BackgroundSettings } from '@shared/types'
import { button, colorPicker, ctx, group, row, segmented, set, setLive, toast } from './controls'

/** Pick an image file and use it. */
export async function uploadImage(): Promise<void> {
  try {
    const name = await vx.invoke('background.pickImage')
    if (name) await set('background', { ...ctx.settings.background, kind: 'image', imagePath: name })
  } catch (e) {
    toast((e as Error).message)
  }
}

const KINDS: { value: BackgroundSettings['kind']; label: string }[] = [
  { value: 'generated', label: 'Theme shapes' },
  { value: 'image', label: 'Image' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'solid', label: 'Solid color' }
]

function pick(kind: BackgroundSettings['kind']): void {
  const bg = ctx.settings.background
  if (kind === 'image' && !bg.imagePath) void uploadImage()
  // A gradient is meant to drift; the Motion switch still stops it.
  else void set('background', { ...bg, kind, ...(kind === 'gradient' ? { animate: true } : {}) })
}

export function wallpaperGroup(): HTMLElement {
  const bg = ctx.settings.background
  const kinds = h(
    'div.seg',
    { role: 'radiogroup', 'aria-label': 'Wallpaper' },
    ...KINDS.map((k) => h(`button${k.value === bg.kind ? '.on' : ''}`, { role: 'radio', 'aria-checked': String(k.value === bg.kind), onclick: () => pick(k.value) }, k.label))
  )
  const rows: (HTMLElement | null)[] = [row('Wallpaper', kinds, { help: bg.kind === 'generated' ? 'Shapes in your theme’s colors, set up below.' : undefined })]
  if (bg.kind === 'gradient') {
    rows.push(
      row('Colors', segmented('background.gradientStops', [{ value: 2, label: '2 accents' }, { value: 3, label: '3 accents' }]), { help: 'Drifts slowly and loops every 34 seconds. Turn off Motion below to keep it still.' }),
      row('Arrangement', button('Reshuffle', () => set('background.seed', Math.floor(Math.random() * 1_000_000)), 'small'))
    )
  }
  if (bg.kind === 'solid') {
    const t = resolveTheme(ctx.settings, matchMedia('(prefers-color-scheme: dark)').matches)
    const colors = { accents: t.accents.accents, bg: t.tokens.background, dark: t.dark }
    const custom = bg.solidColor.startsWith('#')
    const choices = [
      ...SOLID_NAMES.map((v) => ({ value: v as string, label: v === 'theme' ? 'Theme' : `Accent ${v.slice(-1)}` })),
      { value: custom ? bg.solidColor : solidFill(bg.solidColor, colors), label: 'Custom' }
    ]
    rows.push(row('Color', segmented('background.solidColor', choices), { help: 'Strong colors can make text outside cards hard to read.' }))
    if (custom) rows.push(row('Custom color', colorPicker(bg.solidColor, (c) => setLive('background.solidColor', c))))
  }
  return group('Wallpaper', 'wallpaper', ...rows)
}
