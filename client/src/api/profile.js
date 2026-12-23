import axios from 'axios'

const api = axios.create({ baseURL: 'http://localhost:5000', withCredentials: true })

export const getProfile = () => api.get('/api/profile')
export const createProfile = (profile) => api.post('/api/profile', profile)
export const getCurrentUser = () => api.get('/api/auth/me')
export const register = (credentials) => api.post('/api/auth/register', credentials)
export const login = (credentials) => api.post('/api/auth/login', credentials)
export const logout = () => api.post('/api/auth/logout')
export const requestPasswordReset = (email) => api.post('/api/auth/request-password-reset', { email })
export const resetPassword = (token, password) => api.post('/api/auth/reset-password', { token, password })
