import { defaultPromptId, presetPrompts } from '../chat/systemPrompts'

// Old chat backups have bylines but no IDs. A visual fallback never selects a prompt.
const legacy = new Map([...presetPrompts('en'), ...presetPrompts('zh-CN')].map(cat => [cat.name, cat.id]))
const markings = [
  'm40 20 3 4 5 2-5 2-3 4-3-4-5-2 5-2z',
  'M20 23q7-4 16-5-2 14-14 15Z',
  'M31 21q4-4 9 1 6-5 9-1 3 5-9 12-12-7-9-12Z',
  'M47 19q10 1 15 6l-4 10q-10-6-11-16ZM31 19l4 9 3-10Z',
]
function coatNumber(id: string) {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}

// The same custom cat keeps its colors and markings across renames and imports.
export default function CatFace({ id, name, size = 26, live = false }: { id?: string; name?: string; size?: number; live?: boolean }) {
  const key = id ?? (name ? legacy.get(name) ?? name : defaultPromptId)
  const cat = key === 'momo' || key === 'tiaotiao' || key === 'huajuan' ? key : 'custom'
  const coat = cat === 'custom' ? coatNumber(key) : undefined
  return <svg className={'cat-face ' + cat + (live ? ' live' : '')} data-coat={coat !== undefined ? coat % 6 : undefined}
    width={size} height={size} viewBox="0 0 80 80" aria-hidden="true">
    <g className="cat-ears" fill="var(--fur)">
      <path className="ear-left" d="M10 40 9 13Q9 6 15 9L34 22Z" />
      <path className="ear-right" d="M70 40 71 13Q71 6 65 9L46 22Z" />
    </g>
    <path d="M10 35Q12 18 40 18T70 35Q78 71 40 70T10 35" fill="var(--fur)" />
    <g fill="var(--mark)">
      <path d="m14 16 2 12 9-6zm52 0-2 12-9-6z" />
      {cat === 'huajuan' && <path d="M30 19q16-4 26 1c-3 9-9 14-16 14s-10-5-5-10q5-2 7 2-4 0-3 3 7 2 8-7-8-3-17 2Z" />}
      {cat === 'tiaotiao' && <path d="M28 19q4-1 6-1l-1 12Zm9-1h6l-3 15Zm9 0 6 1-5 11ZM9 40l10 4-10 3Zm62 0-10 4 10 3Z" />}
      {cat === 'momo' && <path d="m40 20 3 6-3 5-3-5zM29 59l11 8 11-8q-11 16-22 0Z" />}
      {coat !== undefined && <path d={markings[Math.floor(coat / 6) % markings.length]} />}
    </g>
    <g fill="var(--eye)" className="cat-eyes">
      <ellipse cx="27" cy="42" rx="3.4" ry={cat === 'momo' ? 3.2 : 4.6} />
      <ellipse cx="53" cy="42" rx="3.4" ry={cat === 'momo' ? 3.2 : 4.6} />
    </g>
    <g fill="none" stroke="var(--eye)" strokeLinecap="round" strokeWidth="2.6">
      <path d="m38 49 2 2 2-2m-2 2q-3 6-7 2m7-2q3 6 7 2" />
      <path d="m20 51-10 2m11 2-8 4m47-8 10 2m-11 2 8 4" opacity=".62" strokeWidth="1.6" />
    </g>
    {live && <ellipse className="cat-mouth" cx="40" cy="55" rx="3.5" ry="3" fill="var(--eye)" />}
  </svg>
}
