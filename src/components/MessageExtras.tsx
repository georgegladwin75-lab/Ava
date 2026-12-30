import { isLocalFileUrl, mimeForFile, openExternalUrl, openLocalFile } from '../services/nativeShell'
import { useState } from 'react'
import type { AgentAction, AgentCard, AgentDraft, AgentFile } from '../services/agentActions'

type Props = {
  cards?: AgentCard[]
  files?: AgentFile[]
  drafts?: AgentDraft[]
  actions?: AgentAction[]
  sources?: { title: string; url: string; kind?: 'search' | 'opened' }[]
  draftStatus: Record<string, string>
  actionStatus: Record<string, string>
  onSend: (draft: AgentDraft) => void
  onCancel: (draft: AgentDraft) => void
  onRunAction: (action: AgentAction) => void
  onCancelAction: (action: AgentAction) => void
}

const isImage = (name: string) => /\.(png|jpe?g|webp|gif|svg)$/i.test(name)
const isAudio = (name: string) => /\.(mp3|wav|ogg)$/i.test(name)

function FileView({ file }: { file: AgentFile }) {
  const local = isLocalFileUrl(file.url)
  const [message, setMessage] = useState('')
  const [opening, setOpening] = useState(false)

  async function openFile() {
    if (opening) return
    setOpening(true)
    setMessage('Preparing file for Android…')
    try {
      if (!local) throw new Error('This is an old server file link. Recreate the file in this phone-only AVA build.')
      await openLocalFile({ name: file.name, url: file.url })
      setMessage('Android received the file. Choose an app if prompted.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open the file.')
    } finally {
      setOpening(false)
    }
  }

  return (
    <div className="agent-card">
      <h4>{file.name}</h4>
      {local && isImage(file.name) && <img src={file.url} alt={file.name} loading="lazy" decoding="async" />}
      {local && isAudio(file.name) && <audio controls preload="none" src={file.url} />}
      {local ? (
        <button type="button" className="agent-go" disabled={opening} onClick={() => void openFile()}>
          {opening ? 'Opening…' : `Open ${mimeForFile(file.name).startsWith('image/') ? 'image' : 'file'}`}
        </button>
      ) : (
        <p className="agent-status">This old file link is unavailable in the phone-only build.</p>
      )}
      {message && <p className="agent-status" role="alert">{message}</p>}
    </div>
  )
}

function CardView({ card, index }: { card: AgentCard; index: number }) {
  const data = Array.isArray(card.data) ? card.data : [];
  const items = Array.isArray(card.items) ? card.items : [];
  const displayItems = card.title?.trim().toLowerCase() === 'research verification'
    ? [...new Map(items.map(x => [String(x).trim().toLowerCase(), x])).values()]
    : items;
  const links = Array.isArray(card.links) ? card.links : [];
  const max = Math.max(1, ...data.map(d => Number(d.value) || 0));

  return (
    <div className={`agent-card agent-${card.type}`} style={{ animationDelay: `${Math.min(index, 8) * 70}ms` }}>
      <h4>{card.title}</h4>
      {card.image && <img src={card.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      {card.type === 'chart' && data.length > 0 ? (
        <div className="agent-vbars">
          {data.map(d => (
            <div className="agent-vcol" key={d.label}>
              <div className="agent-vplot">
                <i style={{ height: `${Math.max(4, ((Number(d.value) || 0) / max) * 100)}%` }} />
              </div>
              <span className="agent-vval">{d.value}{card.unit ? ` ${card.unit}` : ''}</span>
              <span className="agent-vlab">{d.label}</span>
            </div>
          ))}
        </div>
      ) : card.type === 'stat' ? (
        <>
          <p className="agent-big">{card.body}</p>
          {items.length > 0 && <p>{items.join(' ')}</p>}
        </>
      ) : card.type === 'list' ? (
        <ul>{displayItems.map((item, i) => <li key={i}>{item}</li>)}</ul>
      ) : card.type === 'steps' ? (
        <ol>{items.map((item, i) => <li key={i}>{item}</li>)}</ol>
      ) : (
        <p>{card.body || items.join(' ')}</p>
      )}
      {links.map(link => (
        <a
          key={link.url}
          href={link.url}
          rel="noopener noreferrer"
          onClick={event => {
            event.preventDefault()
            void openExternalUrl(link.url)
          }}
        >
          {link.title}
        </a>
      ))}
      <span className="agent-meta">{`N-${String(index + 1).padStart(2, '0')} // ${card.type.toUpperCase()}`}</span>
    </div>
  )
}

function DraftView({ draft, status, onSend, onCancel }: {
  draft: AgentDraft
  status?: string
  onSend: (draft: AgentDraft) => void
  onCancel: (draft: AgentDraft) => void
}) {
  return (
    <div className="agent-card agent-draft">
      <h4>Draft {draft.kind} - NOT SENT</h4>
      <p className="agent-field"><span>To</span>{draft.to}</p>
      {draft.kind === 'email' && <p className="agent-field"><span>Subject</span>{draft.subject}</p>}
      {draft.attachments && draft.attachments.length > 0 && (
        <p className="agent-field"><span>Attached</span>{draft.attachments.join(', ')}</p>
      )}
      <p className="agent-field agent-body"><span>Message</span>{draft.body}</p>
      {status ? (
        <p className="agent-status">{status}</p>
      ) : (
        <div className="agent-row">
          <button type="button" className="agent-go" onClick={() => onSend(draft)}>Send</button>
          <button type="button" onClick={() => onCancel(draft)}>Cancel</button>
        </div>
      )}
    </div>
  )
}

function ActionView({ action, status, onRun, onCancel }: {
  action: AgentAction
  status?: string
  onRun: (action: AgentAction) => void
  onCancel: (action: AgentAction) => void
}) {
  return (
    <div className="agent-card agent-draft">
      <h4>Phone action - NOT DONE YET</h4>
      <p>{action.summary}</p>
      {status ? (
        <p className="agent-status">{status}</p>
      ) : (
        <div className="agent-row">
          <button type="button" className="agent-go" onClick={() => onRun(action)}>Do it</button>
          <button type="button" onClick={() => onCancel(action)}>Cancel</button>
        </div>
      )}
    </div>
  )
}

export default function MessageExtras({
  cards, files, drafts, actions, sources, draftStatus, actionStatus, onSend, onCancel, onRunAction, onCancelAction,
}: Props) {
  const cardList = Array.isArray(cards) ? cards : []
  const fileList = Array.isArray(files) ? files : []
  const draftList = Array.isArray(drafts) ? drafts : []
  const actionList = Array.isArray(actions) ? actions : []
  const sourceList = Array.isArray(sources) ? sources.filter(source => source && typeof source.url === 'string' && (source.url.startsWith('https://') || source.url.startsWith('http://'))).slice(0, 12) : []
  if (!cardList.length && !fileList.length && !draftList.length && !actionList.length && !sourceList.length) return null
  return (
    <div className="agent-extras">
      {cardList.map((card, i) => <CardView card={card} index={i} key={i} />)}
      {fileList.map(file => (
        <FileView file={file} key={file.url} />
      ))}
      {draftList.map(draft => (
        <DraftView key={draft.id} draft={draft} status={draftStatus[draft.id]} onSend={onSend} onCancel={onCancel} />
      ))}
      {sourceList.length > 0 && <section className="agent-card agent-research-sources"><h4>Research sources</h4><ol>{sourceList.map(source => <li key={source.url}><a href={source.url} rel="noopener noreferrer" onClick={event => { event.preventDefault(); void openExternalUrl(source.url) }}>{source.title || new URL(source.url).hostname}</a> <span className="agent-meta">{source.kind === 'opened' ? 'Page opened' : 'Search result'}</span></li>)}</ol><span className="agent-meta">Labels distinguish search results from pages AVA opened</span></section>}
      {actionList.map(action => (
        <ActionView key={action.id} action={action} status={actionStatus[action.id]}
          onRun={onRunAction} onCancel={onCancelAction} />
      ))}
    </div>
  )
}
