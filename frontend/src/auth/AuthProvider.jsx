import { useCallback, useEffect, useMemo, useState } from 'react'
import * as authApi from '../api/auth.js'
import { updateMe } from '../api/users.js'
import { AuthContext } from './context.js'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true

    authApi
      .me()
      .then((profile) => {
        if (alive) setUser(profile)
      })
      .catch(() => {
        // Нет активной сессии или бэкенд недоступен — остаёмся гостем.
      })
      .finally(() => {
        if (alive) setLoading(false)
      })

    return () => {
      alive = false
    }
  }, [])

  const login = useCallback(async (email, password) => {
    await authApi.login(email, password)
    const profile = await authApi.me()
    setUser(profile)
    return profile
  }, [])

  const register = useCallback(
    async (payload) => {
      await authApi.register(payload)
      return login(payload.email, payload.password)
    },
    [login],
  )

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      // Сессия могла уже истечь — локально всё равно выходим.
    } finally {
      setUser(null)
    }
  }, [])

  const updateProfile = useCallback(async (payload) => {
    const profile = await updateMe(payload)
    setUser(profile)
    return profile
  }, [])

  const value = useMemo(
    () => ({ user, loading, login, register, logout, updateProfile }),
    [user, loading, login, register, logout, updateProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
