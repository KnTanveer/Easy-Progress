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
export type PersistedDataKey = typeof persistedDataKeys[number]

const legacyDataOwnerKey = 'ep-legacy-data-owner'
const syncStateKey = 'ep-sync-state'
export type PersistedData = Record<string, unknown>
export type UserSyncState = {
  baseData: PersistedData
  revision: number
  pendingData: PersistedData | null
  pendingKeys: PersistedDataKey[]
}
export type CloudDataSnapshot = { data: PersistedData; revision: number }
export type SaveUserDataResult =
  | { status: 'saved'; snapshot: CloudDataSnapshot }
  | { status: 'conflict'; snapshot: CloudDataSnapshot; keys: PersistedDataKey[] }

export function getUserStorageKey(userId: string, key: string) {
  return `ep-user:${userId}:${key}`
}

function isRecord(value: unknown): value is PersistedData {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function localSyncStateKey(userId: string) {
  return getUserStorageKey(userId, syncStateKey)
}

function isPersistedDataKey(value: unknown): value is PersistedDataKey {
  return typeof value === 'string' && persistedDataKeys.some((key) => key === value)
}

function stableJson(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!isRecord(item)) return item
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  })
}

export function arePersistedValuesEqual(left: unknown, right: unknown) {
  return stableJson(left) === stableJson(right)
}

export function getChangedPersistedKeys(base: PersistedData, next: PersistedData): PersistedDataKey[] {
  return persistedDataKeys.filter((key) => !arePersistedValuesEqual(base[key], next[key]))
}

function parseSyncState(value: unknown): UserSyncState {
  if (!isRecord(value)
    || !isRecord(value.baseData)
    || typeof value.revision !== 'number'
    || !Number.isInteger(value.revision)
    || value.revision < 1
    || (value.pendingData !== null && !isRecord(value.pendingData))
    || !Array.isArray(value.pendingKeys)
    || !value.pendingKeys.every(isPersistedDataKey)) {
    throw new Error('The saved local sync state has an invalid format.')
  }
  return {
    baseData: value.baseData,
    revision: value.revision,
    pendingData: value.pendingData,
    pendingKeys: value.pendingKeys,
  }
}

export function readUserSyncState(userId: string): UserSyncState {
  const stored = localStorage.getItem(localSyncStateKey(userId))
  if (stored === null) {
    throw new Error('Sync state is missing. Sign out and sign in again to reload your cloud data.')
  }
  return parseSyncState(JSON.parse(stored))
}

export function writeUserSyncState(userId: string, state: UserSyncState): void {
  localStorage.setItem(localSyncStateKey(userId), JSON.stringify(state))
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

async function fetchUserData(userId: string): Promise<CloudDataSnapshot | null> {
  const { data, error } = await getSupabaseClient()
    .from('user_data')
    .select('data, revision')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw new Error(`Could not load cloud data: ${error.message}`)
  if (data === null) return null
  if (!isRecord(data.data)) throw new Error('The saved cloud data has an invalid format.')
  if (!Number.isInteger(data.revision) || data.revision < 1) {
    throw new Error('The saved cloud data has an invalid revision.')
  }
  return { data: data.data, revision: data.revision }
}

export async function hydrateUserData(userId: string): Promise<void> {
  const client = getSupabaseClient()
  let cloudSnapshot = await fetchUserData(userId)

  if (cloudSnapshot === null) {
    const localData = parseLocalData(userId)
    const { error } = await client.from('user_data').insert({
      user_id: userId,
      data: localData,
      revision: 1,
      updated_at: new Date().toISOString(),
    })

    if (error?.code === '23505') {
      cloudSnapshot = await fetchUserData(userId)
      if (cloudSnapshot === null) throw new Error('Cloud data was created concurrently but could not be loaded.')
    } else if (error) {
      throw new Error(`Could not initialize cloud data: ${error.message}`)
    } else {
      cloudSnapshot = { data: localData, revision: 1 }
    }
  }

  const storedSyncState = localStorage.getItem(localSyncStateKey(userId))
  const syncState = storedSyncState === null ? null : parseSyncState(JSON.parse(storedSyncState))
  if (syncState?.pendingData) {
    for (const key of persistedDataKeys) {
      if (Object.hasOwn(syncState.pendingData, key)) {
        localStorage.setItem(getUserStorageKey(userId, key), JSON.stringify(syncState.pendingData[key]))
      } else {
        localStorage.removeItem(getUserStorageKey(userId, key))
      }
    }
  } else {
    for (const key of persistedDataKeys) {
      if (Object.hasOwn(cloudSnapshot.data, key)) {
        localStorage.setItem(getUserStorageKey(userId, key), JSON.stringify(cloudSnapshot.data[key]))
      } else {
        localStorage.removeItem(getUserStorageKey(userId, key))
      }
    }
    writeUserSyncState(userId, {
      baseData: cloudSnapshot.data,
      revision: cloudSnapshot.revision,
      pendingData: null,
      pendingKeys: [],
    })
  }
  if (localStorage.getItem(legacyDataOwnerKey) === null) {
    localStorage.setItem(legacyDataOwnerKey, userId)
  }
}

export async function saveUserData(userId: string, state: UserSyncState): Promise<SaveUserDataResult> {
  if (state.pendingData === null) {
    return { status: 'saved', snapshot: { data: state.baseData, revision: state.revision } }
  }

  const changedKeys = [...new Set([
    ...state.pendingKeys,
    ...getChangedPersistedKeys(state.baseData, state.pendingData),
  ])]
  if (!changedKeys.length) {
    return { status: 'saved', snapshot: { data: state.baseData, revision: state.revision } }
  }

  const client = getSupabaseClient()

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const currentSnapshot = attempt === 0
      ? { data: state.baseData, revision: state.revision }
      : await fetchUserData(userId)
    if (!currentSnapshot) throw new Error('Cloud data no longer exists for this account.')

    if (attempt > 0) {
      const conflictingKeys = changedKeys.filter((key) => (
        !arePersistedValuesEqual(currentSnapshot.data[key], state.baseData[key])
        && !arePersistedValuesEqual(currentSnapshot.data[key], state.pendingData?.[key])
      ))
      if (conflictingKeys.length) {
        return { status: 'conflict', snapshot: currentSnapshot, keys: conflictingKeys }
      }
    }

    const patchKeys = changedKeys.filter((key) => (
      !arePersistedValuesEqual(currentSnapshot.data[key], state.pendingData?.[key])
    ))
    if (!patchKeys.length) return { status: 'saved', snapshot: currentSnapshot }

    const mergedData = { ...currentSnapshot.data }
    for (const key of patchKeys) mergedData[key] = state.pendingData[key]
    const { data, error } = await client.from('user_data')
      .update({
        data: mergedData,
        revision: currentSnapshot.revision + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('revision', currentSnapshot.revision)
      .select('data, revision')
      .maybeSingle()

    if (error) throw new Error(`Could not save cloud data: ${error.message}`)
    if (data !== null) {
      if (!isRecord(data.data) || !Number.isInteger(data.revision) || data.revision < 1) {
        throw new Error('The saved cloud response has an invalid format.')
      }
      return { status: 'saved', snapshot: { data: data.data, revision: data.revision } }
    }
  }

  throw new Error('Cloud data kept changing while saving. Your pending changes are still stored locally; retry when sync is stable.')
}

export function acknowledgeUserDataSave(
  userId: string,
  submittedData: PersistedData,
  latestLocalData: PersistedData,
  savedSnapshot: CloudDataSnapshot,
): UserSyncState {
  const mergedLocalData = { ...savedSnapshot.data }
  for (const key of persistedDataKeys) {
    if (!arePersistedValuesEqual(latestLocalData[key], submittedData[key])) {
      mergedLocalData[key] = latestLocalData[key]
    }
  }
  const nextState: UserSyncState = {
    baseData: savedSnapshot.data,
    revision: savedSnapshot.revision,
    pendingData: getChangedPersistedKeys(savedSnapshot.data, mergedLocalData).length ? mergedLocalData : null,
    pendingKeys: getChangedPersistedKeys(savedSnapshot.data, mergedLocalData),
  }
  writeUserSyncState(userId, nextState)
  for (const key of persistedDataKeys) {
    if (Object.hasOwn(mergedLocalData, key)) {
      localStorage.setItem(getUserStorageKey(userId, key), JSON.stringify(mergedLocalData[key]))
    } else {
      localStorage.removeItem(getUserStorageKey(userId, key))
    }
  }
  return nextState
}
