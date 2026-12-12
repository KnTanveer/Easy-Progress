import { getSupabaseClient } from './supabase'

export const persistedDataKeys = [
  'ep-tasks',
  'ep-goals',
  'ep-events',
  'ep-sessions',
  'ep-capacity',
  'ep-profile-name',
  'ep-workspace-name',
  'ep-home-widgets',
  'ep-theme',
  'ep-accent',
] as const

const legacyDataOwnerKey = 'ep-legacy-data-owner'
export type PersistedData = Record<string, unknown>

export function getUserStorageKey(userId: string, key: string) {
  return `ep-user:${userId}:${key}`
}

function isRecord(value: unknown): value is PersistedData {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseLocalData(userId: string): PersistedData {
  const scopedData: PersistedData = {}
  for (const key of persistedDataKeys) {
    const stored = localStorage.getItem(getUserStorageKey(userId, key))
    if (stored !== null) scopedData[key] = JSON.parse(stored)
  }
  if (Object.keys(scopedData).length > 0) return scopedData

  const legacyOwner = localStorage.getItem(legacyDataOwnerKey)
  if (legacyOwner && legacyOwner !== userId) return {}

  const legacyData: PersistedData = {}
  for (const key of persistedDataKeys) {
    const stored = localStorage.getItem(key)
    if (stored !== null) legacyData[key] = JSON.parse(stored)
  }
  return legacyData
}

async function fetchUserData(userId: string): Promise<PersistedData | null> {
  const { data, error } = await getSupabaseClient()
    .from('user_data')
    .select('data')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw new Error(`Could not load cloud data: ${error.message}`)
  if (data === null) return null
  if (!isRecord(data.data)) throw new Error('The saved cloud data has an invalid format.')
  return data.data
}

export async function hydrateUserData(userId: string): Promise<void> {
  const client = getSupabaseClient()
  let userData = await fetchUserData(userId)

  if (userData === null) {
    const localData = parseLocalData(userId)
    const { error } = await client.from('user_data').insert({
      user_id: userId,
      data: localData,
      updated_at: new Date().toISOString(),
    })

    if (error?.code === '23505') {
      userData = await fetchUserData(userId)
      if (userData === null) throw new Error('Cloud data was created concurrently but could not be loaded.')
    } else if (error) {
      throw new Error(`Could not initialize cloud data: ${error.message}`)
    } else {
      userData = localData
    }
  }

  for (const key of persistedDataKeys) {
    if (Object.hasOwn(userData, key)) {
      localStorage.setItem(getUserStorageKey(userId, key), JSON.stringify(userData[key]))
    }
  }
  if (localStorage.getItem(legacyDataOwnerKey) === null) {
    localStorage.setItem(legacyDataOwnerKey, userId)
  }
}

export async function saveUserData(userId: string, data: PersistedData): Promise<void> {
  const { error } = await getSupabaseClient().from('user_data').upsert({
    user_id: userId,
    data,
    updated_at: new Date().toISOString(),
  })

  if (error) throw new Error(`Could not save cloud data: ${error.message}`)
}
