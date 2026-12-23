import axios from 'axios'

const api = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '', withCredentials: true })

export const sendCoachMessage = ({ message, history }) =>
  api.post('/api/coach/message', { message, history })

export const listConversations = () =>
  api.get('/api/coach/conversations')

export const createConversation = (title) =>
  api.post('/api/coach/conversations', title ? { title } : {})

export const getConversation = (conversationId) =>
  api.get(`/api/coach/conversations/${encodeURIComponent(conversationId)}`)

export const renameConversation = (conversationId, title) =>
  api.patch(`/api/coach/conversations/${encodeURIComponent(conversationId)}`, { title })

export const deleteConversation = (conversationId) =>
  api.delete(`/api/coach/conversations/${encodeURIComponent(conversationId)}`)

export const sendConversationMessage = (conversationId, message) =>
  api.post(`/api/coach/conversations/${encodeURIComponent(conversationId)}/messages`, { message })
