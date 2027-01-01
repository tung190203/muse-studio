/**
 * Các hàm định dạng ngày tháng, tiền tệ, tìm kiếm và tính trạng thái đơn tránh miss đơn.
 */

export function formatVND(amount) {
  const num = Number(amount) || 0
  return `${num.toLocaleString('vi-VN')}đ`
}

export function toDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseDateKey(dateStr) {
  if (!dateStr) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

export function addDays(dateStr, days) {
  const base = parseDateKey(dateStr) || new Date()
  base.setDate(base.getDate() + days)
  return toDateKey(base)
}

export function diffDays(fromDateStr, toDateStr) {
  const from = parseDateKey(fromDateStr)
  const to = parseDateKey(toDateStr)
  if (!from || !to) return 0
  return Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000))
}

export function formatDateShort(dateStr) {
  if (!dateStr) return '--/--'
  const parts = dateStr.split('-')
  if (parts.length !== 3) return dateStr
  return `${parts[2]}/${parts[1]}`
}

export function formatDateFull(dateStr) {
  if (!dateStr) return '--/--/----'
  const parts = dateStr.split('-')
  if (parts.length !== 3) return dateStr
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

export function formatDateHeading(dateStr, todayStr = toDateKey()) {
  const d = parseDateKey(dateStr)
  if (!d) return dateStr
  const weekdayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
  const weekday = weekdayNames[d.getDay()]
  const formatted = formatDateFull(dateStr)

  if (dateStr === todayStr) return `Hôm nay · ${weekday}, ${formatted}`

  const yesterday = parseDateKey(todayStr)
  yesterday.setDate(yesterday.getDate() - 1)
  if (dateStr === toDateKey(yesterday)) return `Hôm qua · ${weekday}, ${formatted}`

  const tomorrow = parseDateKey(todayStr)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (dateStr === toDateKey(tomorrow)) return `Ngày mai · ${weekday}, ${formatted}`

  return `${weekday}, ${formatted}`
}

export function formatTimeVN(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function formatBytes(bytes) {
  const num = Number(bytes) || 0
  if (num < 1024) return `${num} B`
  if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`
  return `${(num / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

export function normalizeSearchText(text) {
  if (!text) return ''
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

/**
 * Tính trạng thái hiển thị thực tế của đơn để tránh miss đơn.
 */
export function getOrderStatusInfo(order, todayStr = toDateKey()) {
  if (!order) {
    return { key: 'unknown', label: '', badgeClass: '', isOverdue: false, isDueToday: false }
  }

  if (order.status === 'returned') {
    return {
      key: 'returned',
      label: 'Đã trả',
      badgeClass: 'bg-[#EEF5F0] text-[#356347] border-[#C5DBC9]',
      dateClass: 'text-[#766B62]',
      isOverdue: false,
      isDueToday: false
    }
  }

  if (order.status === 'booked') {
    const isPickupToday = order.rent_date === todayStr
    return {
      key: 'booked',
      label: isPickupToday ? 'Lấy hôm nay' : 'Chờ lấy',
      badgeClass: 'bg-[#F0F4F8] text-[#3B5978] border-[#C9D7E4]',
      dateClass: isPickupToday ? 'text-[#3B5978] font-bold' : 'text-[#5C534C]',
      isOverdue: false,
      isDueToday: false
    }
  }

  // status === 'renting'
  if (order.due_date) {
    const diff = diffDays(todayStr, order.due_date)
    if (diff < 0) {
      return {
        key: 'overdue',
        label: `Quá hạn ${Math.abs(diff)} ngày`,
        badgeClass: 'bg-[#FDF1EE] text-[#A63A2B] border-[#E7BAB0]',
        dateClass: 'text-[#A63A2B] font-bold',
        isOverdue: true,
        isDueToday: false
      }
    }
    if (diff === 0) {
      return {
        key: 'due_today',
        label: 'Trả hôm nay',
        badgeClass: 'bg-[#FDF5E7] text-[#9A5B13] border-[#E6C892]',
        dateClass: 'text-[#9A5B13] font-bold',
        isOverdue: false,
        isDueToday: true
      }
    }
    if (diff === 1) {
      return {
        key: 'renting',
        label: 'Trả ngày mai',
        badgeClass: 'bg-[#FDF5E7] text-[#9A5B13] border-[#EBD5A9]',
        dateClass: 'text-[#9A5B13] font-semibold',
        isOverdue: false,
        isDueToday: false
      }
    }
  }

  return {
    key: 'renting',
    label: 'Đang thuê',
    badgeClass: 'bg-[#F6EFE8] text-[#7C563B] border-[#DFCBB8]',
    dateClass: 'text-[#3E3733]',
    isOverdue: false,
    isDueToday: false
  }
}

export function formatCollateralText(order) {
  if (!order) return ''
  if (order.collateral_type === 'cccd') {
    return order.cccd_note ? `Giữ CCCD (${order.cccd_note})` : 'Giữ CCCD'
  }
  const amount = Number(order.deposit_amount) || 0
  return amount > 0 ? `Cọc ${formatVND(amount)}` : 'Tiền cọc'
}
