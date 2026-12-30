import { useEffect, useMemo, useState } from 'react'

type SpaceKind = 'shopping' | 'budget' | 'wellness' | 'trip' | 'study' | 'business' | 'custom'
type SpaceItem = { id: string; text: string; done: boolean }
type BudgetEntry = { id: string; label: string; amount: number; kind: 'income' | 'expense'; category: string; date: string }
type ShoppingEntry = { id: string; name: string; price: number; url: string; status: 'considering' | 'shortlisted' | 'purchased' }
type WellnessEntry = { id: string; habit: string; date: string; note: string }
type TripEntry = { id: string; date: string; time: string; place: string; note: string }
type Space = {
  id: string
  name: string
  kind: SpaceKind
  description: string
  createdAt: number
  updatedAt: number
  targetDate?: string
  targetAmount?: number
  currency?: string
  notes: string
  items: SpaceItem[]
  budgetEntries?: BudgetEntry[]
  shoppingEntries?: ShoppingEntry[]
  wellnessEntries?: WellnessEntry[]
  tripEntries?: TripEntry[]
}
const STORAGE_KEY = 'nova-spaces-v1'
const templates: { kind: SpaceKind; name: string; description: string; items: string[] }[] = [
  { kind: 'shopping', name: 'Shopping tracker', description: 'Compare options, keep a shortlist and record prices.', items: ['Define requirements', 'Compare options', 'Check seller and warranty', 'Decide after review'] },
  { kind: 'budget', name: 'Budget planner', description: 'Track a spending target and money tasks.', items: ['Set monthly target', 'Record fixed expenses', 'Review variable spending', 'Review savings'] },
  { kind: 'wellness', name: 'Wellness routine', description: 'A personal habit and activity checklist, not medical monitoring.', items: ['Plan movement', 'Plan meals and hydration', 'Set a sleep routine', 'Review how the week felt'] },
  { kind: 'trip', name: 'Trip planner', description: 'Organise research, itinerary and booking follow-ups.', items: ['Choose destination and dates', 'Research transport', 'Shortlist stays', 'Prepare itinerary'] },
  { kind: 'study', name: 'Study space', description: 'Break a learning goal into manageable steps.', items: ['Define learning goal', 'Collect study material', 'Create a weekly plan', 'Review progress'] },
  { kind: 'business', name: 'Business workspace', description: 'Organise customer, marketing and operations tasks.', items: ['Define target customer', 'Research the market', 'Plan an offer', 'Review results'] },
]
function readSpaces(): Space[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.filter((item): item is Space => item && typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.items)).slice(0, 100)
  } catch { return [] }
}
const uid = () => `space-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
export default function NovaSpaces({ onClose }: { onClose: () => void }) {
  const [spaces, setSpaces] = useState<Space[]>(readSpaces)
  const [selected, setSelected] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [itemText, setItemText] = useState('')
  const [notice, setNotice] = useState('')
  const [budgetLabel, setBudgetLabel] = useState('')
  const [budgetAmount, setBudgetAmount] = useState('')
  const [budgetKind, setBudgetKind] = useState<'income' | 'expense'>('expense')
  const [budgetCategory, setBudgetCategory] = useState('General')
  const [shoppingName, setShoppingName] = useState('')
  const [shoppingPrice, setShoppingPrice] = useState('')
  const [shoppingUrl, setShoppingUrl] = useState('')
  const [wellnessHabit, setWellnessHabit] = useState('')
  const [wellnessDate, setWellnessDate] = useState(new Date().toISOString().slice(0, 10))
  const [wellnessNote, setWellnessNote] = useState('')
  const [tripDate, setTripDate] = useState('')
  const [tripTime, setTripTime] = useState('')
  const [tripPlace, setTripPlace] = useState('')
  const [tripNote, setTripNote] = useState('')
  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(spaces)) }, [spaces])
  const active = spaces.find(space => space.id === selected) || null
  const totals = useMemo(() => ({
    count: spaces.length,
    done: spaces.reduce((sum, space) => sum + space.items.filter(item => item.done).length, 0),
    tasks: spaces.reduce((sum, space) => sum + space.items.length, 0),
  }), [spaces])
  function createSpace(kind: SpaceKind, name?: string, description?: string, starterItems: string[] = []) {
    const template = templates.find(item => item.kind === kind)
    const now = Date.now()
    const space: Space = {
      id: uid(), name: (name || template?.name || 'My space').trim().slice(0, 60),
      kind, description: description || template?.description || 'A personal workspace.',
      createdAt: now, updatedAt: now, notes: '', items: starterItems.map(text => ({ id: uid(), text, done: false })),
    }
    setSpaces(current => [space, ...current].slice(0, 100))
    setSelected(space.id)
    setNewName('')
    setNotice('Space created and saved on this device.')
  }
  function patchActive(patch: Partial<Space>) {
    if (!active) return
    setSpaces(current => current.map(space => space.id === active.id ? { ...space, ...patch, updatedAt: Date.now() } : space))
  }
  const budgetEntries = active?.budgetEntries || []
  const budgetTotals = budgetEntries.reduce((totals, entry) => { totals[entry.kind] += entry.amount; return totals }, { income: 0, expense: 0 })
  function addBudgetEntry() {
    if (!active || active.kind !== 'budget' || !budgetLabel.trim()) return
    const amount = Number(budgetAmount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000000) return
    patchActive({ budgetEntries: [...budgetEntries, { id: uid(), label: budgetLabel.trim().slice(0, 80), amount: Math.round(amount * 100) / 100, kind: budgetKind, category: budgetCategory.trim().slice(0, 40) || 'General', date: new Date().toISOString().slice(0, 10) }].slice(-500) })
    setBudgetLabel(''); setBudgetAmount('')
  }
  const shoppingEntries = active?.shoppingEntries || []
  function addShoppingEntry() {
    if (!active || active.kind !== 'shopping' || !shoppingName.trim()) return
    const price = shoppingPrice.trim() ? Number(shoppingPrice) : 0
    if (!Number.isFinite(price) || price < 0 || price > 1000000000000) return
    let url = ''
    if (shoppingUrl.trim()) { try { const parsed = new URL(shoppingUrl.trim()); if (!['http:', 'https:'].includes(parsed.protocol)) return; url = parsed.href } catch { return } }
    patchActive({ shoppingEntries: [...shoppingEntries, { id: uid(), name: shoppingName.trim().slice(0, 100), price, url, status: 'considering' as const }].slice(-200) })
    setShoppingName(''); setShoppingPrice(''); setShoppingUrl('')
  }
  const wellnessEntries = active?.wellnessEntries || []
  function addWellnessEntry() {
    if (!active || active.kind !== 'wellness' || !wellnessHabit.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(wellnessDate)) return
    patchActive({ wellnessEntries: [...wellnessEntries, { id: uid(), habit: wellnessHabit.trim().slice(0, 100), date: wellnessDate, note: wellnessNote.trim().slice(0, 240) }].slice(-500) })
    setWellnessHabit(''); setWellnessNote('')
  }
  const tripEntries = active?.tripEntries || []
  function addTripEntry() {
    if (!active || active.kind !== 'trip' || !tripPlace.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(tripDate)) return
    patchActive({ tripEntries: [...tripEntries, { id: uid(), date: tripDate, time: tripTime, place: tripPlace.trim().slice(0, 120), note: tripNote.trim().slice(0, 500) }].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 300) })
    setTripPlace(''); setTripNote(''); setTripTime('')
  }
  function addItem() {
    if (!active || !itemText.trim()) return
    patchActive({ items: [...active.items, { id: uid(), text: itemText.trim().slice(0, 180), done: false }] })
    setItemText('')
  }
  return <section className="nova-spaces-shell" role="dialog" aria-label="AVA Spaces">
    <header className="nova-spaces-header">
      <div><span className="nova-spaces-eyebrow">AVA WORKSPACE</span><h2>Spaces</h2><p>Your personal planners, trackers and project boards.</p></div>
      <button type="button" className="panel-close" onClick={onClose} aria-label="Close Spaces">×</button>
    </header>
    <div className="nova-spaces-summary"><strong>{totals.count} spaces</strong><span>{totals.done} / {totals.tasks} tasks completed</span></div>
    {notice && <p className="nova-spaces-notice" role="status">{notice}</p>}
    {active ? <div className="nova-space-detail">
      <button type="button" className="nova-space-back" onClick={() => setSelected(null)}>← All spaces</button>
      <h3>{active.name}</h3><p>{active.description}</p>
      <label>Target date<input type="date" value={active.targetDate || ''} onChange={event => patchActive({ targetDate: event.target.value })}/></label>
      <label>Target amount (optional)<input type="number" min="0" step="0.01" value={active.targetAmount ?? ''} onChange={event => patchActive({ targetAmount: event.target.value === '' ? undefined : Math.max(0, Number(event.target.value)) })}/></label>
      <label>Currency<input value={active.currency || 'INR'} maxLength={8} onChange={event => patchActive({ currency: event.target.value.toUpperCase() })}/></label>
      {active.kind === 'shopping' && <section className="nova-budget-ledger" aria-label="Shopping shortlist">
        <h4>Shopping shortlist · manual price notes</h4>
        <form className="nova-budget-form" onSubmit={event => { event.preventDefault(); addShoppingEntry() }}>
          <input value={shoppingName} onChange={event => setShoppingName(event.target.value)} placeholder="Product or item" maxLength={100} aria-label="Product name"/>
          <input type="number" min="0" max="1000000000000" step="0.01" value={shoppingPrice} onChange={event => setShoppingPrice(event.target.value)} placeholder="Price (optional)" aria-label="Price"/>
          <input value={shoppingUrl} onChange={event => setShoppingUrl(event.target.value)} placeholder="Product link (optional)" aria-label="Product link"/>
          <button type="submit" disabled={!shoppingName.trim()}>Add to shortlist</button>
        </form>
        <div className="nova-budget-entries">{shoppingEntries.map(entry => <div key={entry.id}><span><strong>{entry.name}</strong><small>{entry.price ? (active.currency || 'INR') + ' ' + entry.price.toFixed(2) : 'Price not recorded'}</small>{entry.url && <a href={entry.url} target="_blank" rel="noreferrer">Open product link</a>}</span><select aria-label={'Status for ' + entry.name} value={entry.status} onChange={event => patchActive({ shoppingEntries: shoppingEntries.map(row => row.id === entry.id ? { ...row, status: event.target.value as ShoppingEntry['status'] } : row) })}><option value="considering">Considering</option><option value="shortlisted">Shortlisted</option><option value="purchased">Purchased</option></select><button type="button" onClick={() => patchActive({ shoppingEntries: shoppingEntries.filter(row => row.id !== entry.id) })} aria-label={'Delete ' + entry.name}>×</button></div>)}</div>
        <p>Prices are entered manually; AVA does not monitor sellers or purchase items automatically.</p>
      </section>}
      {active.kind === 'wellness' && <section className="nova-budget-ledger" aria-label="Wellness habit log">
        <h4>Daily habit check-ins · private on this device</h4>
        <form className="nova-budget-form" onSubmit={event => { event.preventDefault(); addWellnessEntry() }}>
          <input value={wellnessHabit} onChange={event => setWellnessHabit(event.target.value)} placeholder="Habit (walk, water, stretch…)" maxLength={100} aria-label="Habit" />
          <input type="date" value={wellnessDate} onChange={event => setWellnessDate(event.target.value)} aria-label="Check-in date" />
          <input value={wellnessNote} onChange={event => setWellnessNote(event.target.value)} placeholder="Optional note" maxLength={240} aria-label="Wellness note" />
          <button type="submit" disabled={!wellnessHabit.trim()}>Log check-in</button>
        </form>
        <div className="nova-budget-entries">{wellnessEntries.slice().reverse().map(entry => <div key={entry.id}><span><strong>{entry.habit}</strong><small>{entry.date}{entry.note ? ' · ' + entry.note : ''}</small></span><button type="button" onClick={() => patchActive({ wellnessEntries: wellnessEntries.filter(row => row.id !== entry.id) })} aria-label={'Delete ' + entry.habit}>×</button></div>)}</div>
        <p>Habit notes only. This is not medical monitoring, diagnosis or emergency support.</p>
      </section>}
      {active.kind === 'trip' && <section className="nova-budget-ledger" aria-label="Trip itinerary">
        <h4>Itinerary · organise places and plans</h4>
        <form className="nova-budget-form" onSubmit={event => { event.preventDefault(); addTripEntry() }}>
          <input type="date" value={tripDate} onChange={event => setTripDate(event.target.value)} aria-label="Itinerary date" required />
          <input type="time" value={tripTime} onChange={event => setTripTime(event.target.value)} aria-label="Itinerary time" />
          <input value={tripPlace} onChange={event => setTripPlace(event.target.value)} placeholder="Place or activity" maxLength={120} aria-label="Place or activity" />
          <input value={tripNote} onChange={event => setTripNote(event.target.value)} placeholder="Notes (optional)" maxLength={500} aria-label="Trip notes" />
          <button type="submit" disabled={!tripDate || !tripPlace.trim()}>Add itinerary item</button>
        </form>
        <div className="nova-budget-entries">{tripEntries.map(entry => <div key={entry.id}><span><strong>{entry.place}</strong><small>{entry.date}{entry.time ? ' · ' + entry.time : ''}{entry.note ? ' · ' + entry.note : ''}</small></span><button type="button" onClick={() => patchActive({ tripEntries: tripEntries.filter(row => row.id !== entry.id) })} aria-label={'Delete ' + entry.place}>×</button></div>)}</div>
        <p>Planning only. AVA does not book transport or accommodation from this itinerary.</p>
      </section>}
      {active.kind === 'budget' && <section className="nova-budget-ledger" aria-label="Budget ledger">
        <h4>Money tracker · stored on this device</h4>
        <div className="nova-budget-totals"><span>Income<strong>{active.currency || 'INR'} {budgetTotals.income.toFixed(2)}</strong></span><span>Expenses<strong>{active.currency || 'INR'} {budgetTotals.expense.toFixed(2)}</strong></span><span>Balance<strong>{active.currency || 'INR'} {(budgetTotals.income - budgetTotals.expense).toFixed(2)}</strong></span></div>
        <form className="nova-budget-form" onSubmit={event => { event.preventDefault(); addBudgetEntry() }}>
          <input value={budgetLabel} onChange={event => setBudgetLabel(event.target.value)} placeholder="Description" maxLength={80} aria-label="Transaction description"/>
          <input type="number" min="0.01" max="1000000000000" step="0.01" value={budgetAmount} onChange={event => setBudgetAmount(event.target.value)} placeholder="Amount" aria-label="Transaction amount"/>
          <select value={budgetKind} onChange={event => setBudgetKind(event.target.value as 'income' | 'expense')} aria-label="Transaction type"><option value="expense">Expense</option><option value="income">Income</option></select>
          <input value={budgetCategory} onChange={event => setBudgetCategory(event.target.value)} placeholder="Category" maxLength={40} aria-label="Transaction category"/>
          <button type="submit" disabled={!budgetLabel.trim() || !(Number(budgetAmount) > 0)}>Add entry</button>
        </form>
        <div className="nova-budget-entries">{budgetEntries.slice().reverse().map(entry => <div key={entry.id}><span><strong>{entry.label}</strong><small>{entry.category} · {entry.date}</small></span><strong>{entry.kind === 'income' ? '+' : '−'}{active.currency || 'INR'} {entry.amount.toFixed(2)}</strong><button type="button" onClick={() => patchActive({ budgetEntries: budgetEntries.filter(row => row.id !== entry.id) })} aria-label={'Delete ' + entry.label}>×</button></div>)}</div>
        <p>Manual tracking only. No bank connection or automatic financial advice.</p>
      </section>}
      <div className="nova-space-items">{active.items.map(item => <label key={item.id} className="nova-space-item"><input type="checkbox" checked={item.done} onChange={event => patchActive({ items: active.items.map(row => row.id === item.id ? { ...row, done: event.target.checked } : row) })}/><span className={item.done ? 'done' : ''}>{item.text}</span><button type="button" onClick={() => patchActive({ items: active.items.filter(row => row.id !== item.id) })} aria-label={`Delete ${item.text}`}>×</button></label>)}</div>
      <form className="nova-space-add" onSubmit={event => { event.preventDefault(); addItem() }}><input value={itemText} onChange={event => setItemText(event.target.value)} placeholder="Add a task…" maxLength={180}/><button type="submit" disabled={!itemText.trim()}>Add</button></form>
      <label>Notes<textarea value={active.notes} maxLength={5000} rows={5} placeholder="Keep research, links, decisions and notes here…" onChange={event => patchActive({ notes: event.target.value })}/></label>
      <button type="button" className="nova-space-delete" onClick={() => { setSpaces(current => current.filter(space => space.id !== active.id)); setSelected(null); setNotice('Space deleted from this device.') }}>Delete space</button>
    </div> : <>
      <div className="nova-space-create"><h3>Create a space</h3><div className="nova-space-create-row"><input value={newName} onChange={event => setNewName(event.target.value)} placeholder="Name your own space" maxLength={60}/><button type="button" onClick={() => createSpace('custom', newName || 'My space')} disabled={!newName.trim()}>Create</button></div></div>
      <h3 className="nova-space-section-title">Start with a template</h3>
      <div className="nova-space-templates">{templates.map(template => <button type="button" key={template.kind} onClick={() => createSpace(template.kind, undefined, undefined, template.items)}><strong>{template.name}</strong><span>{template.description}</span><small>＋ Create space</small></button>)}</div>
      <h3 className="nova-space-section-title">Your spaces</h3>
      {spaces.length ? <div className="nova-space-list">{spaces.map(space => <button type="button" key={space.id} onClick={() => setSelected(space.id)}><span><strong>{space.name}</strong><small>{space.kind} · {space.items.filter(item => item.done).length}/{space.items.length} tasks</small></span><span>›</span></button>)}</div> : <p className="nova-space-empty">No spaces yet. Create one above to get started.</p>}
    </>}
    <p className="nova-spaces-footnote">Spaces are stored locally on this device. They do not automatically connect to shopping, banking, health, travel or social accounts. External actions still require supported integrations and permissions.</p>
  </section>
}
