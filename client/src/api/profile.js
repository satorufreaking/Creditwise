import axios from 'axios'

const api = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '', withCredentials: true })

export const getProfile = () => api.get('/api/profile')
export const createProfile = (profile) => api.post('/api/profile', profile)
export const addAccount = (account) => api.post('/api/profile/accounts', account)
export const updateAccount = (accountId, account) => api.put(`/api/profile/accounts/${accountId}`, account)
export const deleteAccount = (accountId) => api.delete(`/api/profile/accounts/${accountId}`)
export const getCurrentUser = () => api.get('/api/auth/me')
export const register = (credentials) => api.post('/api/auth/register', credentials)
export const login = (credentials) => api.post('/api/auth/login', credentials)
export const logout = () => api.post('/api/auth/logout')
export const requestPasswordReset = (email) => api.post('/api/auth/request-password-reset', { email })
export const resetPassword = (token, password) => api.post('/api/auth/reset-password', { token, password })
export const simulateDebt = (payload) => api.post('/api/profile/simulate-debt', payload)
