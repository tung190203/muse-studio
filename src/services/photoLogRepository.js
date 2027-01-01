/**
 * Tầng lưu trữ đơn thuê & ảnh có note.
 * - Khi có `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY`: tự động lưu & đồng bộ qua
 *   Supabase PostgreSQL (`orders`, `order_photos`) + Supabase Storage (`rental-photos`).
 * - Khi chưa cấu hình biến môi trường: tự động dùng IndexedDB cục bộ để chạy thử không lỗi.
 */

import { openDB } from 'idb'
import { isSupabaseConfigured, STORAGE_BUCKET, supabase } from './supabaseClient'

const DB_NAME = 'thue-do-nhanh-v2-db'
const DB_VERSION = 1
const ORDERS_STORE = 'orders'
const PHOTOS_STORE = 'order_photos'

let dbPromise = null

export function isCloudConnected() {
  return isSupabaseConfigured
}

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(ORDERS_STORE)) {
          const orderStore = db.createObjectStore(ORDERS_STORE, { keyPath: 'id' })
          orderStore.createIndex('rent_date', 'rent_date', { unique: false })
          orderStore.createIndex('status', 'status', { unique: false })
        }
        if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
          const photoStore = db.createObjectStore(PHOTOS_STORE, { keyPath: 'id' })
          photoStore.createIndex('order_id', 'order_id', { unique: false })
        }
      }
    })
  }
  return dbPromise
}

function generateId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

async function uploadPhotoPairToSupabase(orderId, photoId, item) {
  const thumbPath = `${orderId}/${photoId}_thumb.jpg`
  const fullPath = `${orderId}/${photoId}_full.jpg`

  const [thumbRes, fullRes] = await Promise.all([
    supabase.storage.from(STORAGE_BUCKET).upload(thumbPath, item.thumb_blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: true
    }),
    supabase.storage.from(STORAGE_BUCKET).upload(fullPath, item.full_blob, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: true
    })
  ])

  if (thumbRes.error) throw new Error(`Lỗi tải ảnh thumbnail: ${thumbRes.error.message}`)
  if (fullRes.error) throw new Error(`Lỗi tải ảnh chính: ${fullRes.error.message}`)

  const { data: thumbPublic } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(thumbPath)
  const { data: fullPublic } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(fullPath)

  return {
    thumb_path: thumbPath,
    full_path: fullPath,
    thumb_url: thumbPublic.publicUrl,
    full_url: fullPublic.publicUrl
  }
}

/**
 * Lấy toàn bộ danh sách đơn kèm mảng ảnh của từng đơn.
 */
export async function listOrdersWithPhotos() {
  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_photos(*)')
      .order('rent_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (error) throw new Error(`Không thể tải dữ liệu từ Supabase: ${error.message}`)

    return (data || []).map((row) => {
      const photos = (row.order_photos || []).sort((a, b) =>
        String(a.created_at || '').localeCompare(String(b.created_at || ''))
      )
      const { order_photos, ...orderFields } = row
      return { ...orderFields, photos }
    })
  }

  const db = await getDB()
  const [orders, photos] = await Promise.all([db.getAll(ORDERS_STORE), db.getAll(PHOTOS_STORE)])

  const photoMap = new Map()
  for (const p of photos) {
    const list = photoMap.get(p.order_id) || []
    list.push(p)
    photoMap.set(p.order_id, list)
  }

  return orders
    .map((order) => ({
      ...order,
      photos: (photoMap.get(order.id) || []).sort((a, b) =>
        String(a.created_at || '').localeCompare(String(b.created_at || ''))
      )
    }))
    .sort((a, b) => {
      const dateCmp = String(b.rent_date || '').localeCompare(String(a.rent_date || ''))
      if (dateCmp !== 0) return dateCmp
      return String(b.created_at || '').localeCompare(String(a.created_at || ''))
    })
}

/**
 * Tạo đơn mới (kèm 0 hoặc nhiều ảnh).
 */
export async function createOrder(orderInput, photoItems = []) {
  const nowIso = new Date().toISOString()
  const order = {
    id: generateId('ord'),
    customer_name: String(orderInput.customer_name || '').trim(),
    customer_phone: String(orderInput.customer_phone || '').trim(),
    rent_date: orderInput.rent_date,
    due_date: orderInput.due_date || orderInput.rent_date,
    collateral_type: orderInput.collateral_type === 'cccd' ? 'cccd' : 'cash',
    deposit_amount: orderInput.collateral_type === 'cash' ? Number(orderInput.deposit_amount) || 0 : 0,
    cccd_note: orderInput.collateral_type === 'cccd' ? String(orderInput.cccd_note || '').trim() : '',
    status: orderInput.status || 'renting',
    returned_at: orderInput.status === 'returned' ? nowIso : null,
    note: String(orderInput.note || '').trim(),
    created_at: nowIso,
    updated_at: nowIso
  }

  if (isSupabaseConfigured) {
    const { error: orderErr } = await supabase.from('orders').insert(order)
    if (orderErr) throw new Error(`Không thể tạo đơn: ${orderErr.message}`)

    if (photoItems.length > 0) {
      const photoRows = await Promise.all(
        photoItems.map(async (item) => {
          const photoId = generateId('pho')
          const uploaded = await uploadPhotoPairToSupabase(order.id, photoId, item)
          return {
            id: photoId,
            order_id: order.id,
            note: String(item.note || '').trim(),
            ...uploaded,
            original_size_bytes: Number(item.original_size_bytes) || 0,
            compressed_size_bytes: Number(item.compressed_size_bytes) || 0,
            created_at: nowIso,
            updated_at: nowIso
          }
        })
      )

      const { error: photosErr } = await supabase.from('order_photos').insert(photoRows)
      if (photosErr) throw new Error(`Không thể lưu ảnh: ${photosErr.message}`)
    }

    return order
  }

  const db = await getDB()
  const tx = db.transaction([ORDERS_STORE, PHOTOS_STORE], 'readwrite')
  await tx.objectStore(ORDERS_STORE).put(order)

  const photoStore = tx.objectStore(PHOTOS_STORE)
  for (const item of photoItems) {
    await photoStore.put({
      id: generateId('pho'),
      order_id: order.id,
      note: String(item.note || '').trim(),
      thumb_blob: item.thumb_blob,
      full_blob: item.full_blob,
      original_size_bytes: Number(item.original_size_bytes) || 0,
      compressed_size_bytes: Number(item.compressed_size_bytes) || 0,
      created_at: nowIso,
      updated_at: nowIso
    })
  }

  await tx.done
  return order
}

/**
 * Cập nhật thông tin đơn và ảnh.
 */
export async function updateOrder(
  orderId,
  updates = {},
  { addedPhotos = [], removedPhotoIds = [], updatedPhotoNotes = {} } = {}
) {
  const nowIso = new Date().toISOString()

  if (isSupabaseConfigured) {
    const patch = { updated_at: nowIso }
    if (updates.customer_name !== undefined) patch.customer_name = String(updates.customer_name).trim()
    if (updates.customer_phone !== undefined) patch.customer_phone = String(updates.customer_phone).trim()
    if (updates.rent_date !== undefined) patch.rent_date = updates.rent_date
    if (updates.due_date !== undefined) patch.due_date = updates.due_date
    if (updates.collateral_type !== undefined) {
      patch.collateral_type = updates.collateral_type === 'cccd' ? 'cccd' : 'cash'
      if (patch.collateral_type === 'cash') {
        patch.deposit_amount = Number(updates.deposit_amount) || 0
        patch.cccd_note = ''
      } else {
        patch.deposit_amount = 0
        patch.cccd_note = String(updates.cccd_note || '').trim()
      }
    }
    if (updates.status !== undefined) patch.status = updates.status
    if (updates.note !== undefined) patch.note = String(updates.note).trim()

    const { data: updatedOrder, error: updErr } = await supabase
      .from('orders')
      .update(patch)
      .eq('id', orderId)
      .select()
      .single()

    if (updErr) throw new Error(`Không thể cập nhật đơn: ${updErr.message}`)

    // Xóa ảnh cũ (DB + Storage)
    if (removedPhotoIds.length > 0) {
      const { data: toRemove } = await supabase
        .from('order_photos')
        .select('id, thumb_path, full_path')
        .in('id', removedPhotoIds)

      const paths = (toRemove || []).flatMap((p) => [p.thumb_path, p.full_path]).filter(Boolean)
      if (paths.length > 0) {
        await supabase.storage.from(STORAGE_BUCKET).remove(paths)
      }
      await supabase.from('order_photos').delete().in('id', removedPhotoIds)
    }

    // Cập nhật note ảnh cũ
    const noteEntries = Object.entries(updatedPhotoNotes)
    if (noteEntries.length > 0) {
      await Promise.all(
        noteEntries.map(([pid, noteText]) =>
          supabase
            .from('order_photos')
            .update({ note: String(noteText || '').trim(), updated_at: nowIso })
            .eq('id', pid)
        )
      )
    }

    // Upload & thêm ảnh mới
    if (addedPhotos.length > 0) {
      const photoRows = await Promise.all(
        addedPhotos.map(async (item) => {
          const photoId = generateId('pho')
          const uploaded = await uploadPhotoPairToSupabase(orderId, photoId, item)
          return {
            id: photoId,
            order_id: orderId,
            note: String(item.note || '').trim(),
            ...uploaded,
            original_size_bytes: Number(item.original_size_bytes) || 0,
            compressed_size_bytes: Number(item.compressed_size_bytes) || 0,
            created_at: nowIso,
            updated_at: nowIso
          }
        })
      )
      const { error: addErr } = await supabase.from('order_photos').insert(photoRows)
      if (addErr) throw new Error(`Không thể thêm ảnh mới: ${addErr.message}`)
    }

    return updatedOrder
  }

  const db = await getDB()
  const existing = await db.get(ORDERS_STORE, orderId)
  if (!existing) throw new Error('Không tìm thấy đơn thuê')

  const collateralType = updates.collateral_type ?? existing.collateral_type
  const nextOrder = {
    ...existing,
    customer_name:
      updates.customer_name !== undefined ? String(updates.customer_name).trim() : existing.customer_name,
    customer_phone:
      updates.customer_phone !== undefined ? String(updates.customer_phone).trim() : existing.customer_phone,
    rent_date: updates.rent_date ?? existing.rent_date,
    due_date: updates.due_date ?? existing.due_date,
    collateral_type: collateralType,
    deposit_amount:
      collateralType === 'cash'
        ? updates.deposit_amount !== undefined
          ? Number(updates.deposit_amount) || 0
          : existing.deposit_amount
        : 0,
    cccd_note:
      collateralType === 'cccd'
        ? updates.cccd_note !== undefined
          ? String(updates.cccd_note).trim()
          : existing.cccd_note
        : '',
    status: updates.status ?? existing.status,
    note: updates.note !== undefined ? String(updates.note).trim() : existing.note,
    updated_at: nowIso
  }

  const tx = db.transaction([ORDERS_STORE, PHOTOS_STORE], 'readwrite')
  await tx.objectStore(ORDERS_STORE).put(nextOrder)
  const photoStore = tx.objectStore(PHOTOS_STORE)

  for (const pid of removedPhotoIds) {
    await photoStore.delete(pid)
  }

  for (const [pid, noteText] of Object.entries(updatedPhotoNotes)) {
    const p = await photoStore.get(pid)
    if (p) {
      await photoStore.put({ ...p, note: String(noteText || '').trim(), updated_at: nowIso })
    }
  }

  for (const item of addedPhotos) {
    await photoStore.put({
      id: generateId('pho'),
      order_id: orderId,
      note: String(item.note || '').trim(),
      thumb_blob: item.thumb_blob,
      full_blob: item.full_blob,
      original_size_bytes: Number(item.original_size_bytes) || 0,
      compressed_size_bytes: Number(item.compressed_size_bytes) || 0,
      created_at: nowIso,
      updated_at: nowIso
    })
  }

  await tx.done
  return nextOrder
}

/**
 * Chuyển trạng thái đơn nhanh.
 */
export async function updateOrderStatus(orderId, status) {
  const nowIso = new Date().toISOString()

  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('orders')
      .update({
        status,
        returned_at: status === 'returned' ? nowIso : null,
        updated_at: nowIso
      })
      .eq('id', orderId)
      .select()
      .single()

    if (error) throw new Error(`Không thể cập nhật trạng thái: ${error.message}`)
    return data
  }

  const db = await getDB()
  const existing = await db.get(ORDERS_STORE, orderId)
  if (!existing) throw new Error('Không tìm thấy đơn thuê')

  const next = {
    ...existing,
    status,
    returned_at: status === 'returned' ? nowIso : null,
    updated_at: nowIso
  }
  await db.put(ORDERS_STORE, next)
  return next
}

/**
 * Xóa 1 ảnh khỏi đơn (xóa cả file trên Supabase Storage nếu đang nối cloud).
 */
export async function deleteSinglePhoto(photoId) {
  if (isSupabaseConfigured) {
    const { data: photo } = await supabase
      .from('order_photos')
      .select('id, thumb_path, full_path')
      .eq('id', photoId)
      .single()

    if (photo) {
      const paths = [photo.thumb_path, photo.full_path].filter(Boolean)
      if (paths.length > 0) {
        await supabase.storage.from(STORAGE_BUCKET).remove(paths)
      }
    }
    const { error } = await supabase.from('order_photos').delete().eq('id', photoId)
    if (error) throw new Error(`Không thể xóa ảnh: ${error.message}`)
    return
  }

  const db = await getDB()
  await db.delete(PHOTOS_STORE, photoId)
}

/**
 * Xóa hẳn 1 đơn và toàn bộ ảnh đi kèm (DB + Storage).
 */
export async function deleteOrder(orderId) {
  if (isSupabaseConfigured) {
    const { data: photos } = await supabase
      .from('order_photos')
      .select('thumb_path, full_path')
      .eq('order_id', orderId)

    const paths = (photos || []).flatMap((p) => [p.thumb_path, p.full_path]).filter(Boolean)
    if (paths.length > 0) {
      await supabase.storage.from(STORAGE_BUCKET).remove(paths)
    }
    const { error } = await supabase.from('orders').delete().eq('id', orderId)
    if (error) throw new Error(`Không thể xóa đơn: ${error.message}`)
    return
  }

  const db = await getDB()
  const photos = await db.getAllFromIndex(PHOTOS_STORE, 'order_id', orderId)
  const tx = db.transaction([ORDERS_STORE, PHOTOS_STORE], 'readwrite')
  await tx.objectStore(ORDERS_STORE).delete(orderId)
  const photoStore = tx.objectStore(PHOTOS_STORE)
  for (const p of photos) {
    await photoStore.delete(p.id)
  }
  await tx.done
}
