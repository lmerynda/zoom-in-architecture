/**
 * What the Architecture page reads from the app's backend, which reads it from
 * zoom-in-architecture: the viewer service when it answers, else the stored
 * models in the checkout the settings name.
 */
import { useAppApi } from '@kirocrew/app-sdk'
import { useCallback, useEffect, useState } from 'react'

export const API = '/apps/zoom-architecture/api'
export const AGENT = 'zoom-architect'

export interface Config {
  viewer_url: string | null
  checkout: string | null
  can_start_viewer: boolean
}

export interface MapEntry {
  name: string
  title: string
  at: string | null
  views: string[]
}

export interface MapList {
  source: 'viewer' | 'store' | null
  viewer_answers: boolean
  maps: MapEntry[]
}

export interface ViewerStatus {
  viewer_answers: boolean
  /** How the viewer this page started is doing; null when it started none. */
  started: 'starting' | 'running' | 'exited' | null
  log: string
}

export interface Card {
  id: string
  title: string
  kind: string
  technology: string
  description: string
  files: number
}

export interface MapDetail {
  name: string
  title: string
  source: 'viewer' | 'store'
  published: { commit?: string; dirty?: boolean; at?: string } | null
  changed_since: { commit?: string; at?: string } | null
  counts: { files: number; parts: number; links: number; features: number }
  landscape: (Card & { parts: Card[]; more_parts: number })[]
  features: { title: string; carried_by: string[] }[]
}

export function errorText(error: unknown): string {
  const body = (error as { body?: string })?.body
  if (body) {
    try {
      return JSON.parse(body).error ?? body
    } catch {
      return body
    }
  }
  return error instanceof Error ? error.message : String(error)
}

/** GETs `path` (null: nothing to load); `reload` fetches it again. */
export function useLoad<T>(path: string | null) {
  const api = useAppApi()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [generation, setGeneration] = useState(0)

  useEffect(() => {
    if (path === null) {
      setData(null)
      setError(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    api
      .get<T>(path)
      .then((value) => {
        if (!cancelled) setData(value)
      })
      .catch((reason) => {
        if (!cancelled) {
          setData(null)
          setError(errorText(reason))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // useAppApi is the host's client; a new object per render must not refetch.
  }, [path, generation])

  const reload = useCallback(() => setGeneration((value) => value + 1), [])
  return { data, error, loading, reload }
}

/** The viewer page for one map: zoom-in-architecture opens a map by `?model=<name>`. */
export function viewerLink(viewerUrl: string, name: string): string {
  return `${viewerUrl}/?model=${encodeURIComponent(name)}`
}

/**
 * The dashboard frames only pages on this machine (its CSP admits loopback
 * origins); a viewer elsewhere opens in a tab of its own instead.
 */
export function framable(viewerUrl: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '0.0.0.0'].includes(new URL(viewerUrl).hostname)
  } catch {
    return false
  }
}

export function when(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString()
}
