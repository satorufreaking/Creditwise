import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bot,
  Calculator,
  Check,
  HelpCircle,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  User,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  sendConversationMessage,
} from '../api/coach'

import { formatINR } from '../utils/currency'

const MOBILE_BREAKPOINT = 900

const inr = { format: formatINR }

const getErrorMessage = (error, fallback = 'Could not reach CreditWise Coach right now. Please try again.') => {
  if (error.response?.status === 401) {
    return 'Your session has expired. Please refresh the page and log in again.'
  }
  return error.response?.data?.error || fallback
}

const formatTimestamp = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const sortConversationsDesc = (list) =>
  [...list].sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())

const mapServerMessages = (items) =>
  (items || []).map((msg) => ({
    id: msg._id,
    role: msg.role === 'assistant' ? 'coach' : 'user',
    text: msg.content,
    createdAt: msg.createdAt,
  }))

const buildSuggestedQuestions = (profile, analysis) => {
  const summary = analysis?.accountSummary
  const cardLimit = summary ? summary.totalCardLimit : profile?.totalCreditLimit
  const cardBalance = summary ? summary.totalCardBalance : profile?.outstandingBalance
  const hasLimit = Number.isFinite(cardLimit) && cardLimit > 0
  const utilization = analysis?.creditUtilization
  const paymentExample = hasLimit && cardBalance > 0
    ? inr.format(Math.min(10000, Math.max(1000, Math.round(cardBalance / 2 / 500) * 500)))
    : '₹10,000'

  return [
    {
      icon: TrendingDown,
      title: utilization !== null && utilization >= 30 ? 'Why is my utilization high?' : 'How healthy is my credit profile?',
      prompt: utilization !== null && utilization >= 30
        ? 'Why is my utilization high?'
        : 'How healthy is my credit profile?',
    },
    {
      icon: Calculator,
      title: `What if I pay ${paymentExample}?`,
      prompt: `What happens if I pay ${paymentExample}?`,
    },
    {
      icon: Sparkles,
      title: 'How can I reduce my debt?',
      prompt: 'How can I reduce my debt safely with my current profile?',
    },
    {
      icon: HelpCircle,
      title: 'Explain utilization simply',
      prompt: "Explain credit utilization like I'm a beginner.",
    },
  ]
}

// Safe React inline formatter for **bold** and ₹ amounts (no raw HTML injection).
const renderInlineText = (text, keyPrefix) => {
  const parts = String(text).split(/(\*\*[^*]+\*\*|₹[\d,]+(?:\.\d{1,2})?)/g)
  return parts.map((part, idx) => {
    if (!part) return null
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={`${keyPrefix}-b-${idx}`}>{renderInlineText(part.slice(2, -2), `${keyPrefix}-b-${idx}`)}</strong>
    }
    if (part.startsWith('₹')) {
      return <span className="coach-currency" key={`${keyPrefix}-c-${idx}`}>{part}</span>
    }
    return part
  })
}

const renderMessageContent = (text) => {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const blocks = []
  let listType = null
  let listItems = []

  const flushList = (key) => {
    if (!listItems.length) return
    if (listType === 'ol') {
      blocks.push(
        <ol className="coach-md-list" key={`ol-${key}`}>
          {listItems.map((item, idx) => <li key={idx}>{renderInlineText(item, `ol-${key}-${idx}`)}</li>)}
        </ol>
      )
    } else {
      blocks.push(
        <ul className="coach-md-list" key={`ul-${key}`}>
          {listItems.map((item, idx) => <li key={idx}>{renderInlineText(item, `ul-${key}-${idx}`)}</li>)}
        </ul>
      )
    }
    listType = null
    listItems = []
  }

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim()
    if (!line) {
      flushList(index)
      return
    }
    const bulletMatch = line.match(/^(?:[-*•])\s+(.+)$/)
    if (bulletMatch) {
      if (listType && listType !== 'ul') flushList(index)
      listType = 'ul'
      listItems.push(bulletMatch[1])
      return
    }
    const numberedMatch = line.match(/^\d+[.)]\s+(.+)$/)
    if (numberedMatch) {
      if (listType && listType !== 'ol') flushList(index)
      listType = 'ol'
      listItems.push(numberedMatch[1])
      return
    }
    flushList(index)
    blocks.push(
      <p key={`p-${index}`}>{renderInlineText(line, `p-${index}`)}</p>
    )
  })

  flushList('end')
  return blocks
}

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT

export default function CreditCoach({ profile, analysis }) {
  const [conversations, setConversations] = useState([])
  const [activeConversationId, setActiveConversationId] = useState(null)
  const [messages, setMessages] = useState([])
  const [message, setMessage] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(() => !isMobileViewport())
  const [isMobile, setIsMobile] = useState(() => isMobileViewport())

  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const [isLoadingConversation, setIsLoadingConversation] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [lastFailedPrompt, setLastFailedPrompt] = useState('')

  const [editingId, setEditingId] = useState(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [busyActionId, setBusyActionId] = useState(null)

  const chatLogRef = useRef(null)
  const inputRef = useRef(null)
  const pendingIdRef = useRef(0)
  const isNearBottomRef = useRef(true)
  const forceScrollRef = useRef(true)
  const wasMobileRef = useRef(isMobileViewport())
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const hasProfile = Boolean(profile && analysis)

  useEffect(() => {
    const handleResize = () => {
      const mobile = isMobileViewport()
      setIsMobile(mobile)
      if (mobile && !wasMobileRef.current) {
        setSidebarOpen(false)
      } else if (!mobile && wasMobileRef.current) {
        setSidebarOpen(true)
      }
      wasMobileRef.current = mobile
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    if (!isMobile || !sidebarOpen) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isMobile, sidebarOpen])

  useEffect(() => {
    const el = chatLogRef.current
    if (!el) return
    if (isLoadingConversation) return

    if (messages.length === 0 && !isSending) {
      el.scrollTop = 0
      isNearBottomRef.current = true
      forceScrollRef.current = false
      return
    }

    if (forceScrollRef.current || isNearBottomRef.current) {
      const useInstant = forceScrollRef.current
      el.scrollTo({
        top: el.scrollHeight,
        behavior: useInstant ? 'auto' : 'smooth',
      })
      forceScrollRef.current = false
      isNearBottomRef.current = true
    }
  }, [messages, isSending, isLoadingConversation])

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [message])

  // Load saved conversations on mount and restore the latest conversation automatically.
  useEffect(() => {
    if (!hasProfile) return undefined
    let cancelled = false

    const hydrateLatest = async () => {
      setIsLoadingHistory(true)
      setHistoryError('')
      try {
        const { data } = await listConversations()
        if (cancelled) return
        const list = sortConversationsDesc(data.conversations || [])
        setConversations(list)
        if (list.length > 0) {
          const latestId = list[0]._id
          setActiveConversationId(latestId)
          forceScrollRef.current = true
          const detail = await getConversation(latestId)
          if (cancelled) return
          setMessages(mapServerMessages(detail.data.messages))
        } else {
          setActiveConversationId(null)
          setMessages([])
        }
      } catch (requestError) {
        if (cancelled) return
        setHistoryError(getErrorMessage(requestError, 'Could not load your previous conversations.'))
      } finally {
        if (!cancelled) setIsLoadingHistory(false)
      }
    }

    hydrateLatest()
    return () => { cancelled = true }
  }, [hasProfile])

  if (!hasProfile) {
    return (
      <section className="coach-empty-shell" id="credit-coach">
        <div className="coach-empty-icon"><Bot aria-hidden="true" /></div>
        <p className="eyebrow">AI Coach</p>
        <h2>Personal guidance, when your profile is ready</h2>
        <p>Create a credit profile to start chatting with your AI credit coach using your own verified ₹ figures.</p>
        <NavLink className="primary-button welcome-cta coach-cta" to="/profile">Add credit profile</NavLink>
      </section>
    )
  }

  const suggestedQuestions = buildSuggestedQuestions(profile, analysis)
  const activeConversation = conversations.find((item) => item._id === activeConversationId)

  const handleThreadScroll = () => {
    const el = chatLogRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distanceFromBottom <= 96
    isNearBottomRef.current = nearBottom
    setShowJumpToLatest(!nearBottom && messages.length > 0)
  }

  const scrollToLatest = () => {
    const el = chatLogRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    isNearBottomRef.current = true
    setShowJumpToLatest(false)
  }

  const openConversation = async (conversationId) => {
    if (isSending) return
    if (conversationId === activeConversationId) {
      if (isMobile) setSidebarOpen(false)
      return
    }
    setEditingId(null)
    setConfirmDeleteId(null)
    setError('')
    setLastFailedPrompt('')
    setShowJumpToLatest(false)
    forceScrollRef.current = true
    isNearBottomRef.current = true
    setIsLoadingConversation(true)
    setActiveConversationId(conversationId)
    if (isMobile) setSidebarOpen(false)

    try {
      const { data } = await getConversation(conversationId)
      setMessages(mapServerMessages(data.messages))
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not open that conversation.'))
      setMessages([])
    } finally {
      setIsLoadingConversation(false)
    }
  }

  const startNewChat = () => {
    if (isSending) return
    setActiveConversationId(null)
    setMessages([])
    setMessage('')
    setError('')
    setLastFailedPrompt('')
    setEditingId(null)
    setConfirmDeleteId(null)
    setShowJumpToLatest(false)
    forceScrollRef.current = false
    isNearBottomRef.current = true
    if (chatLogRef.current) {
      chatLogRef.current.scrollTop = 0
    }
    if (isMobile) setSidebarOpen(false)
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }

  const beginRename = (conv, event) => {
    event.stopPropagation()
    setConfirmDeleteId(null)
    setEditingId(conv._id)
    setEditingTitle(conv.title)
  }

  const cancelRename = (event) => {
    if (event) event.stopPropagation()
    setEditingId(null)
    setEditingTitle('')
  }

  const submitRename = async (conversationId, event) => {
    if (event) {
      event.preventDefault()
      event.stopPropagation()
    }
    const trimmed = editingTitle.trim()
    if (!trimmed) return
    setBusyActionId(conversationId)
    setHistoryError('')
    try {
      const { data } = await renameConversation(conversationId, trimmed)
      setConversations((current) =>
        sortConversationsDesc(current.map((item) => (item._id === conversationId ? data.conversation : item)))
      )
      setEditingId(null)
      setEditingTitle('')
    } catch (requestError) {
      setHistoryError(getErrorMessage(requestError, 'Could not rename this conversation.'))
    } finally {
      setBusyActionId(null)
    }
  }

  const requestDelete = (conversationId, event) => {
    event.stopPropagation()
    setEditingId(null)
    setConfirmDeleteId(conversationId)
  }

  const cancelDelete = (event) => {
    if (event) event.stopPropagation()
    setConfirmDeleteId(null)
  }

  const confirmDelete = async (conversationId, event) => {
    if (event) event.stopPropagation()
    setBusyActionId(conversationId)
    setHistoryError('')
    try {
      await deleteConversation(conversationId)
      const remaining = conversations.filter((item) => item._id !== conversationId)
      setConversations(remaining)
      setConfirmDeleteId(null)

      if (activeConversationId === conversationId) {
        if (remaining.length > 0) {
          const nextId = remaining[0]._id
          setActiveConversationId(nextId)
          setIsLoadingConversation(true)
          try {
            const { data } = await getConversation(nextId)
            setMessages(mapServerMessages(data.messages))
          } finally {
            setIsLoadingConversation(false)
          }
        } else {
          setActiveConversationId(null)
          setMessages([])
        }
      }
    } catch (requestError) {
      setHistoryError(getErrorMessage(requestError, 'Could not delete this conversation.'))
    } finally {
      setBusyActionId(null)
    }
  }

  const dispatchMessage = async (promptText, baseMessages, targetConversationId) => {
    setIsSending(true)
    setError('')
    setLastFailedPrompt('')

    let conversationId = targetConversationId
    try {
      if (!conversationId) {
        const created = await createConversation()
        conversationId = created.data.conversation._id
        setActiveConversationId(conversationId)
        setConversations((current) => sortConversationsDesc([created.data.conversation, ...current]))
      }

      const { data } = await sendConversationMessage(conversationId, promptText)
      setConversations((current) => {
        const exists = current.some((item) => item._id === data.conversation._id)
        const next = exists
          ? current.map((item) => (item._id === data.conversation._id ? data.conversation : item))
          : [data.conversation, ...current]
        return sortConversationsDesc(next)
      })
      setMessages([
        ...baseMessages,
        ...mapServerMessages([data.userMessage, data.assistantMessage]),
      ])
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      setLastFailedPrompt(promptText)
      setMessages(baseMessages)
      setMessage(promptText)
    } finally {
      setIsSending(false)
    }
  }

  const sendPrompt = async (rawText) => {
    if (isSending || isLoadingConversation) return
    const trimmed = String(rawText || '').trim()
    if (!trimmed) return

    const priorMessages = messages
    setMessage('')
    forceScrollRef.current = true
    isNearBottomRef.current = true
    setShowJumpToLatest(false)
    pendingIdRef.current += 1
    setMessages([...priorMessages, { id: `pending-${pendingIdRef.current}`, role: 'user', text: trimmed }])
    await dispatchMessage(trimmed, priorMessages, activeConversationId)
  }

  const submit = async (event) => {
    event.preventDefault()
    await sendPrompt(message)
  }

  const retryLastMessage = async () => {
    if (isSending || !lastFailedPrompt) return
    await sendPrompt(lastFailedPrompt)
  }

  const handleTextareaKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit(event)
    }
  }

  const summary = analysis.accountSummary
  const totalDebt = summary ? summary.totalOutstandingDebt : profile.outstandingBalance
  const totalCardLimit = summary ? summary.totalCardLimit : profile.totalCreditLimit
  const utilizationLabel = analysis.creditUtilization === null
    ? 'No card limit'
    : `${analysis.creditUtilization}% card usage`

  return (
    <section
      className={`coach-shell${sidebarOpen ? ' sidebar-open' : ' sidebar-closed'}`}
      id="credit-coach"
      aria-label="CreditWise Coach"
    >
      {isMobile && sidebarOpen && (
        <button
          type="button"
          className="coach-backdrop"
          aria-label="Close conversation sidebar"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`coach-sidebar${sidebarOpen ? ' open' : ''}`}
        aria-label="Conversation history"
        aria-hidden={!sidebarOpen}
      >
        <div className="coach-sidebar-header">
          <button
            type="button"
            className="coach-new-chat"
            onClick={startNewChat}
            disabled={isSending}
          >
            <MessageSquarePlus aria-hidden="true" />
            <span>New chat</span>
          </button>
          <button
            type="button"
            className="coach-icon-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            title="Close sidebar"
          >
            {isMobile ? <X aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>

        <div className="coach-sidebar-body">
          <p className="coach-sidebar-label">Recent chats</p>

          {historyError && (
            <div className="coach-history-error" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>{historyError}</span>
            </div>
          )}

          {isLoadingHistory ? (
            <div className="coach-history-empty">
              <span className="spinner coach-spinner" />
              Loading conversations…
            </div>
          ) : conversations.length === 0 ? (
            <p className="coach-history-empty">No conversations yet. Start a chat to save it here.</p>
          ) : (
            <ul className="coach-history-list">
              {conversations.map((conv) => {
                const isActive = conv._id === activeConversationId
                const isEditing = editingId === conv._id
                const isDeleting = confirmDeleteId === conv._id
                const isBusy = busyActionId === conv._id

                return (
                  <li key={conv._id} className={`coach-history-item${isActive ? ' active' : ''}`}>
                    {isEditing ? (
                      <form className="coach-rename-form" onSubmit={(e) => submitRename(conv._id, e)}>
                        <input
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          maxLength={80}
                          aria-label="Conversation title"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') cancelRename(e)
                          }}
                          disabled={isBusy}
                        />
                        <button type="submit" aria-label="Save title" disabled={isBusy || !editingTitle.trim()}>
                          <Check aria-hidden="true" />
                        </button>
                        <button type="button" aria-label="Cancel rename" onClick={cancelRename} disabled={isBusy}>
                          <X aria-hidden="true" />
                        </button>
                      </form>
                    ) : isDeleting ? (
                      <div className="coach-delete-confirm">
                        <span>Delete chat?</span>
                        <div>
                          <button type="button" className="danger" onClick={(e) => confirmDelete(conv._id, e)} disabled={isBusy}>
                            Delete
                          </button>
                          <button type="button" onClick={cancelDelete} disabled={isBusy}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="coach-history-select"
                          onClick={() => openConversation(conv._id)}
                          aria-current={isActive ? 'true' : undefined}
                        >
                          <MessageSquare aria-hidden="true" className="coach-history-icon" />
                          <span className="coach-history-text">
                            <span className="coach-history-title">{conv.title}</span>
                            <span className="coach-history-meta">{formatTimestamp(conv.lastMessageAt)}</span>
                          </span>
                        </button>
                        <div className="coach-history-actions">
                          <button
                            type="button"
                            aria-label={`Rename ${conv.title}`}
                            title="Rename"
                            onClick={(e) => beginRename(conv, e)}
                            disabled={isBusy}
                          >
                            <Pencil aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${conv.title}`}
                            title="Delete"
                            onClick={(e) => requestDelete(conv._id, e)}
                            disabled={isBusy}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="coach-sidebar-footer">
          <ShieldCheck aria-hidden="true" />
          <span>Saved securely to your account</span>
        </div>
      </aside>

      <div className="coach-main">
        <header className="coach-topbar">
          <div className="coach-topbar-left">
            {!sidebarOpen && (
              <>
                <button
                  type="button"
                  className="coach-icon-btn"
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open sidebar"
                  title="Open sidebar"
                >
                  <PanelLeftOpen aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="coach-icon-btn"
                  onClick={startNewChat}
                  aria-label="New chat"
                  title="New chat"
                  disabled={isSending}
                >
                  <MessageSquarePlus aria-hidden="true" />
                </button>
              </>
            )}
            <div className="coach-topbar-title">
              <h2 id="coach-title">{activeConversation ? activeConversation.title : 'CreditWise Coach'}</h2>
              <span className="coach-context-tag">
                {inr.format(totalDebt)} total debt · {utilizationLabel}
              </span>
            </div>
          </div>
          <span className="coach-ai-label">CreditWise Coach · Live guidance</span>
        </header>

        <div
          className="coach-thread"
          ref={chatLogRef}
          onScroll={handleThreadScroll}
          aria-live="polite"
        >
          {isLoadingConversation ? (
            <div className="coach-center-state">
              <span className="spinner" />
              <span>Loading conversation…</span>
            </div>
          ) : messages.length === 0 && !isSending ? (
            <div className="coach-welcome">
              <div className="coach-welcome-avatar">
                <Bot aria-hidden="true" />
              </div>
              <h3>How can I help with your credit today?</h3>
              <p>
                Ask about your card utilization, compare accounts, model a payment in ₹, or plan steady debt reduction.
                Every calculation comes straight from your saved profile.
              </p>
              <div className="coach-snapshot-strip" aria-label="Active profile context">
                <div>
                  <span>Total debt</span>
                  <strong>{inr.format(totalDebt)}</strong>
                </div>
                <div>
                  <span>Card limit</span>
                  <strong>{inr.format(totalCardLimit)}</strong>
                </div>
                <div>
                  <span>Card usage</span>
                  <strong>{analysis.creditUtilization === null ? 'N/A' : `${analysis.creditUtilization}%`}</strong>
                </div>
              </div>
              <div className="coach-suggestions" role="group" aria-label="Suggested questions">
                {suggestedQuestions.map(({ icon: Icon, title, prompt }) => (
                  <button
                    key={title}
                    type="button"
                    className="coach-suggestion-card"
                    onClick={() => sendPrompt(prompt)}
                    disabled={isSending}
                  >
                    <span className="coach-suggestion-icon"><Icon aria-hidden="true" /></span>
                    <span className="coach-suggestion-copy">
                      <strong>{title}</strong>
                      <small>{prompt}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="coach-messages">
              {messages.map((item, index) => {
                const isCoach = item.role === 'coach'
                return (
                  <article
                    className={`coach-msg-row ${isCoach ? 'coach' : 'user'}`}
                    key={item.id || `${item.role}-${index}`}
                  >
                    <div className="coach-avatar" aria-hidden="true">
                      {isCoach ? <Bot /> : <User />}
                    </div>
                    <div className="coach-bubble-wrap">
                      <div className="coach-msg-meta">
                        <strong>{isCoach ? 'CreditWise Coach' : 'You'}</strong>
                        {item.createdAt && <time>{formatTimestamp(item.createdAt)}</time>}
                      </div>
                      <div className={`coach-bubble ${isCoach ? 'coach' : 'user'}`}>
                        {isCoach ? renderMessageContent(item.text) : <p>{renderInlineText(item.text, `u-${index}`)}</p>}
                      </div>
                    </div>
                  </article>
                )
              })}

              {isSending && (
                <article className="coach-msg-row coach" aria-label="CreditWise Coach is typing">
                  <div className="coach-avatar" aria-hidden="true">
                    <Bot />
                  </div>
                  <div className="coach-bubble-wrap">
                    <div className="coach-msg-meta">
                      <strong>CreditWise Coach</strong>
                    </div>
                    <div className="coach-bubble coach coach-typing">
                      <span className="typing-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <span className="sr-only">CreditWise Coach is thinking…</span>
                    </div>
                  </div>
                </article>
              )}
            </div>
          )}
        </div>

        <div className="coach-composer-area">
          {showJumpToLatest && messages.length > 0 && !isLoadingConversation && (
            <div className="coach-jump-wrap">
              <button
                type="button"
                className="coach-jump-btn"
                onClick={scrollToLatest}
                aria-label="Scroll to latest message"
              >
                <ArrowDown aria-hidden="true" />
                <span>Jump to latest</span>
              </button>
            </div>
          )}
          {error && (
            <div className="coach-error" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>{error}</span>
              {lastFailedPrompt && (
                <button type="button" className="coach-retry" onClick={retryLastMessage} disabled={isSending}>
                  <RefreshCw aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          )}

          <form className="coach-composer" onSubmit={submit}>
            <label className="sr-only" htmlFor="coach-message">Message CreditWise Coach</label>
            <textarea
              ref={inputRef}
              id="coach-message"
              rows={1}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Ask about your utilization, a ₹ payment, or debt reduction…"
              maxLength={1500}
              disabled={isSending || isLoadingConversation}
            />
            <button
              type="submit"
              className="coach-send-btn"
              aria-label="Send message"
              disabled={isSending || isLoadingConversation || !message.trim()}
            >
              <ArrowUp aria-hidden="true" />
            </button>
          </form>

          <p className="coach-disclaimer">
            <MessageCircle aria-hidden="true" />
            AI guidance based on your saved profile and backend-calculated ₹ figures. Not an official bureau score or guarantee.
          </p>
        </div>
      </div>
    </section>
  )
}
