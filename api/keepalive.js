/**
 * Vercel Cron Job chạy mỗi ngày 1 lần để giữ Supabase Free luôn hoạt động,
 * không bị tạm ngủ (pause) khi shop nghỉ nhiều ngày liên tiếp.
 */
export default async function handler(req, res) {
  const url = process.env.VITE_SUPABASE_URL?.trim()
  const key = process.env.VITE_SUPABASE_ANON_KEY?.trim()

  if (!url || !key) {
    return res.status(200).json({ ok: false, reason: 'Missing Supabase env vars' })
  }

  try {
    const response = await fetch(`${url}/rest/v1/orders?select=id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`
      }
    })

    if (!response.ok) {
      const text = await response.text()
      return res.status(502).json({ ok: false, status: response.status, error: text })
    }

    return res.status(200).json({
      ok: true,
      pinged_at: new Date().toISOString()
    })
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message })
  }
}
