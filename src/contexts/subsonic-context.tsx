import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { getItem, setItem, STORES } from '../utils/storage'
import subsonicService from '../utils/subsonic'
import { useAudioPlayer } from './audio-player-context'
import { useOfflineDownloadStore } from '../stores/offline-downloads-store'
import { downloadManager } from '../services/download-manager'

interface SubsonicContextType {
  subsonicEnabled: boolean
  setSubsonicEnabled: (enabled: boolean) => void
  isInitialized: boolean
  loggedIn: boolean
}

const SubsonicContext = createContext<SubsonicContextType | undefined>(undefined)

const SUBSONIC_ENABLED_KEY = 'subsonic-enabled-preference'

export const SubsonicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [subsonicEnabled, setSubsonicEnabledState] = useState<boolean>(true)
  const [isInitialized, setIsInitialized] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const { clearQueue, currentSong } = useAudioPlayer()
  const wasAvailableRef = useRef(false)
  const currentSongRef = useRef(currentSong)
  useEffect(() => {
    currentSongRef.current = currentSong
  }, [currentSong])

  useEffect(() => {
    const unsubscribe = subsonicService.onCredentialsChanged((status) => {
      setLoggedIn(status.configured)
      if (status.configured) {
        const accountKey = subsonicService.getAccountKey?.();
        if (accountKey) {
          useOfflineDownloadStore.getState().initializeForAccount(accountKey);
          downloadManager.resumeInterruptedDownloads(accountKey);
        }
      } else {
        useOfflineDownloadStore.getState().initializeForAccount(null);
      }
    })

    // The first credentials event fires while the service module initializes,
    // before this listener exists, so resume anything the store restored.
    const accountKey = useOfflineDownloadStore.getState().currentAccountKey;
    if (accountKey) {
      downloadManager.resumeInterruptedDownloads(accountKey);
    }

    return () => {
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const loadPreference = async () => {
      const stored = await getItem<boolean>(STORES.SETTINGS, SUBSONIC_ENABLED_KEY)
      if (stored !== null) {
        setSubsonicEnabledState(stored)
      }
      setIsInitialized(true)
    }
    loadPreference()
  }, [])

  const setSubsonicEnabled = useCallback((enabled: boolean) => {
    setSubsonicEnabledState(enabled)
    setItem(STORES.SETTINGS, SUBSONIC_ENABLED_KEY, enabled)
  }, [])

  useEffect(() => {
    if (!isInitialized) return

    const available = subsonicEnabled && loggedIn
    if (wasAvailableRef.current && !available && !currentSongRef.current?.localFileUri) {
      clearQueue()
    }
    wasAvailableRef.current = available
  }, [subsonicEnabled, loggedIn, isInitialized, clearQueue])

  const contextValue = useMemo(
    () => ({ subsonicEnabled, setSubsonicEnabled, isInitialized, loggedIn }),
    [subsonicEnabled, setSubsonicEnabled, isInitialized, loggedIn],
  )

  return (
    <SubsonicContext.Provider value={contextValue}>
      {children}
    </SubsonicContext.Provider>
  )
}

export const useSubsonic = () => {
  const context = useContext(SubsonicContext)
  if (context === undefined) {
    throw new Error('useSubsonic must be used within a SubsonicProvider')
  }
  return context
}
