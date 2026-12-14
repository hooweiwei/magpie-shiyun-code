// 时云 Code: Cookie panel session → existing API key → OpenAI Chat Completions.
const PROVIDER = "shiyuncode"
const PANEL_SITE = "https://wb.vurio.ai"
const GATEWAY_BASE = "https://api.nuoda.vip/v1"
const ICON_DATA_URI = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+CiAgPGRlZnM+CiAgICA8bGluZWFyR3JhZGllbnQgaWQ9ImJnIiB4MT0iOCIgeTE9IjYiIHgyPSI1NiIgeTI9IjYwIiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+CiAgICAgIDxzdG9wIHN0b3AtY29sb3I9IiMxYjE0MTAiLz4KICAgICAgPHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMDcwNjA3Ii8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPGxpbmVhckdyYWRpZW50IGlkPSJmZyIgeDE9IjE2IiB5MT0iMTQiIHgyPSI1MCIgeTI9IjUyIiBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+CiAgICAgIDxzdG9wIHN0b3AtY29sb3I9IiNmZmUwOWEiLz4KICAgICAgPHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjZThiNTRhIi8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogIDwvZGVmcz4KICA8cmVjdCB3aWR0aD0iNjQiIGhlaWdodD0iNjQiIHJ4PSIxNCIgZmlsbD0idXJsKCNiZykiLz4KICA8cmVjdCB4PSIxLjUiIHk9IjEuNSIgd2lkdGg9IjYxIiBoZWlnaHQ9IjYxIiByeD0iMTIuNSIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjM2EyZDIyIi8+CiAgPGNpcmNsZSBjeD0iMzIiIGN5PSIzMiIgcj0iMTYiIGZpbGw9Im5vbmUiIHN0cm9rZT0idXJsKCNmZykiIHN0cm9rZS13aWR0aD0iNCIvPgogIDx0ZXh0IHg9IjMyIiB5PSIzOCIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZm9udC1mYW1pbHk9Ii1hcHBsZS1zeXN0ZW0sIFNlZ29lIFVJLCBzYW5zLXNlcmlmIiBmb250LXNpemU9IjE1IiBmb250LXdlaWdodD0iNzAwIiBmaWxsPSIjZmZlMDlhIj7ml7Y8L3RleHQ+Cjwvc3ZnPgo="
const str = value => typeof value === "string" ? value.trim() : ""
const finite = value => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null

// Accept only HTTPS gateway URLs. Panel cookies never accompany gateway requests.
function baseUrl(raw) {
  const url = new URL(str(raw) || GATEWAY_BASE)
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("面板返回了无效的 HTTPS 网关地址")
  }
  return url.href.replace(/\/+$/, "")
}

function cookieFromInput(raw) {
  let text = str(raw)
  if (text.startsWith("{")) {
    try {
      const value = JSON.parse(text)
      text = str(value.cookie) || str(value.Cookie)
    } catch { return "" }
  }
  text = text.replace(/^cookie:\s*/i, "")
  if (!text || /[\r\n]/.test(text)) return ""
  const pairs = text.split(";").map(piece => piece.trim()).filter(Boolean)
  if (!pairs.length || pairs.some(piece => !/^[!#$%&'*+.^_`|~\w-]+=[\x21-\x3A\x3C-\x7E]*$/.test(piece))) return ""
  return pairs.join("; ")
}
const cookieOf = auth => cookieFromInput(auth?.refresh) || cookieFromInput(auth?.metadata?.cookie)
const keyOf = auth => str(auth?.key) || str(auth?.access)

// Apply Set-Cookie rotation/deletion while preserving the other session cookies.
function mergeResponseCookies(cookie, headers) {
  const jar = new Map(cookie.split(/;\s*/).filter(Boolean).map(pair => {
    const i = pair.indexOf("=")
    return [pair.slice(0, i), pair.slice(i + 1)]
  }))
  const lines = headers.getSetCookie?.() ?? (headers.get("set-cookie")?.split(/,(?=\s*[^;,=\s]+=)/) || [])
  for (const line of lines) {
    const [pair, ...attrs] = line.split(";")
    const i = pair.indexOf("=")
    if (i < 1) continue
    const name = pair.slice(0, i).trim()
    const value = pair.slice(i + 1).trim()
    const expired = attrs.some(attr => {
      const [k, ...v] = attr.trim().split("=")
      return k.toLowerCase() === "max-age" && Number(v.join("=")) <= 0 ||
        k.toLowerCase() === "expires" && Date.parse(v.join("=")) <= Date.now()
    })
    if (!value || expired) jar.delete(name)
    else jar.set(name, value)
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
}

async function panelRequest(path, { cookie = "", signal } = {}) {
  signal?.throwIfAborted()
  const res = await fetch(`${PANEL_SITE}${path}`, {
    headers: { accept: "application/json", ...(cookie ? { cookie } : {}) },
    redirect: "error",
    signal: signal ?? AbortSignal.timeout(15_000),
  })
  let data
  try { data = await res.json() } catch { data = null }
  // Do not echo server bodies, which may contain credentials or HTML.
  return {
    ok: res.ok && data?.ok !== false && data !== null,
    status: res.status,
    data,
    cookie: mergeResponseCookies(cookie, res.headers),
  }
}
const validProfile = data => data?.profile && str(data.profile.uuid)
const expiredError = () => Object.assign(new Error("时云 Code 网页 Cookie 已过期，请重新登录"), { signIn: "expired", status: 401 })

async function readAccount(cookie, signal) {
  const me = await panelRequest("/api/user/profile", { cookie, signal })
  if (me.status === 401) throw expiredError()
  if (!me.ok || !validProfile(me.data)) throw new Error(`读取账号失败（HTTP ${me.status}），请核对网页 Cookie`)
  const token = await panelRequest("/api/user/token-key", { cookie: me.cookie, signal })
  if (token.status === 401) throw expiredError()
  if (!token.ok || !str(token.data?.key)) throw new Error(`读取现有 API Key 失败（HTTP ${token.status}）`)
  signal?.throwIfAborted()
  const profile = me.data.profile
  return {
    access: str(token.data.key), refresh: token.cookie, expires: 0,
    accountId: profile.uuid, uid: profile.uuid,
    name: str(profile.nickname) || str(profile.username) || `时云 ${profile.uuid.slice(0, 8)}`,
    metadata: {
      baseUrl: baseUrl(token.data.api_base_url || profile.api_base_url),
      balance: finite(profile.balance), pricePerPoint: finite(profile.price_per_point),
    },
  }
}

function modelEntry(id, row = {}) {
  return {
    id, name: str(row.name) || id,
    limit: { context: finite(row.max_input) || 200000, output: finite(row.max_output) || 32000 },
    tool_call: row.supports_tool !== false,
    reasoning: row.supports_reasoning === true,
    modalities: { input: row.images === true ? ["text", "image"] : ["text"], output: ["text"] },
    // Panel prices are in CNY; Magpie's model cost fields are USD, so omit them.
  }
}
const SEEDS = {
  "deepseek-v4.1-flash": { max_input: 1048576, max_output: 393216, supports_tool: true, supports_reasoning: true, images: true },
}

export const ShiyuncodePlugin = async (input) => {
  async function persistCookie(auth, cookie) {
    if (cookie === cookieOf(auth)) return
    const metadata = { ...(auth.metadata ?? {}) }
    delete metadata.cookie
    await input?.client?.auth?.set?.({ path: { id: PROVIDER }, body: { ...auth, refresh: cookie, metadata } })
  }
  function cookieFlow(url, signal) {
    return {
      url, ...(url ? {} : { opened: true }), method: "code",
      instructions: "在 wb.vurio.ai 登录后，打开开发者工具 → Network → 刷新页面 → 选择 /api/user/profile → Request Headers → Cookie，复制整段 name=value; name2=value2 粘贴到此处。不要复制 Set-Cookie。",
      callback: async (code, meta, argSignal) => {
        const inner = argSignal ?? meta?.signal ?? signal
        inner?.throwIfAborted()
        const cookie = cookieFromInput(code)
        if (!cookie) return { type: "failed", error: "没有识别到 Cookie，请粘贴单行 name=value 形式的整段 Cookie。" }
        try { return { type: "success", ...await readAccount(cookie, inner) } }
        catch (error) {
          inner?.throwIfAborted()
          return { type: "failed", error: error?.signIn ? error.message : "读取时云 Code 账号或 API Key 失败，请核对 Cookie 并稍后重试。" }
        }
      },
    }
  }
  return {
    config: async cfg => {
      cfg.provider ??= {}
      cfg.provider[PROVIDER] ??= {
        name: "时云 Code", npm: "@ai-sdk/openai-compatible", api: GATEWAY_BASE,
        models: Object.fromEntries(Object.entries(SEEDS).map(([id, row]) => [id, modelEntry(id, row)])),
      }
    },
    auth: {
      provider: PROVIDER, icon: ICON_DATA_URI, maxConcurrency: 4,
      methods: [
        { type: "oauth", label: "时云 Code 浏览器 Cookie 登录", authorize: async (_inputs, ctx) => cookieFlow(PANEL_SITE, ctx?.signal) },
        { type: "oauth", label: "时云 Code 粘贴 Cookie", authorize: async (_inputs, ctx) => cookieFlow("", ctx?.signal) },
      ],
      async loader(getAuth) {
        let auth = await getAuth()
        if (!keyOf(auth) && cookieOf(auth)) {
          const next = await readAccount(cookieOf(auth))
          auth = { ...auth, ...next, metadata: { ...auth.metadata, ...next.metadata } }
          await input?.client?.auth?.set?.({ path: { id: PROVIDER }, body: auth })
        }
        const key = keyOf(auth)
        return {
          apiKey: key, baseURL: baseUrl(auth?.metadata?.baseUrl),
          async fetch(reqInput, init = {}) {
            if (!key) throw expiredError()
            return fetch(reqInput, init)
          },
        }
      },
      async refresh(auth) {
        const cookie = cookieOf(auth)
        if (!cookie) throw expiredError()
        const next = await readAccount(cookie)
        return { ...auth, ...next, metadata: { ...auth.metadata, ...next.metadata } }
      },
      async usage(getAuth) {
        const auth = await getAuth()
        const cookie = cookieOf(auth)
        if (!cookie) return { signIn: "expired", error: "缺少网页 Cookie，请重新登录", windows: [] }
        try {
          const res = await panelRequest("/api/user/profile", { cookie, signal: AbortSignal.timeout(8000) })
          if (res.status === 401) return { signIn: "expired", error: "网页 Cookie 已过期，请重新登录", windows: [] }
          if (!res.ok || !validProfile(res.data)) return { error: `读取余额失败（HTTP ${res.status}）`, windows: [] }
          await persistCookie(auth, res.cookie)
          const p = res.data.profile
          const windows = []
          const balance = finite(p.balance), price = finite(p.price_per_point)
          if (balance !== null) windows.push({ name: "积分余额", display: `${balance.toLocaleString("zh-CN")} 积分${price !== null ? ` · 约 ¥${(balance * price).toFixed(2)}` : ""}` })
          const recent = await panelRequest("/api/user/usage?page=1&size=50", { cookie: res.cookie, signal: AbortSignal.timeout(8000) }).catch(() => null)
          if (recent?.ok) {
            await persistCookie({ ...auth, refresh: res.cookie }, recent.cookie)
            const rows = Array.isArray(recent.data.items) ? recent.data.items : []
            if (finite(recent.data.total) !== null) windows.push({ name: "累计请求", display: `${recent.data.total} 次` })
            if (rows.length) windows.push({ name: `最近 ${rows.length} 次`, display: `${rows.reduce((n, r) => n + (finite(r.points) ?? 0), 0).toLocaleString("zh-CN")} 积分` })
          } else windows.push({ name: "最近用量", display: "暂时无法读取", aside: true })
          return { plan: p.prepaid ? "预付积分" : "时云 Code", windows }
        } catch { return { error: "读取时云 Code 用量失败，请稍后重试", windows: [] } }
      },
    },
    provider: {
      id: PROVIDER,
      async models(provider, { auth, signal } = {}) {
        try {
          // Public panel catalog carries the actual context/output/tool/image capabilities.
          const catalog = await panelRequest("/api/public/models", { signal })
          const rows = catalog.ok && Array.isArray(catalog.data.models) ? catalog.data.models : []
          const entries = rows.filter(row => str(row.model_id)).map(row => [str(row.model_id), modelEntry(str(row.model_id), row)])
          if (entries.length) return Object.fromEntries(entries)
        } catch { if (signal?.aborted) throw signal.reason }
        if (keyOf(auth)) {
          try {
            const res = await fetch(`${baseUrl(auth.metadata?.baseUrl)}/models`, {
              headers: { authorization: `Bearer ${keyOf(auth)}`, accept: "application/json" },
              redirect: "error", signal: signal ?? AbortSignal.timeout(10000),
            })
            const data = res.ok ? await res.json() : null
            const rows = Array.isArray(data?.data) ? data.data : []
            const entries = rows.filter(row => str(row.id)).map(row => [str(row.id), modelEntry(str(row.id))])
            if (entries.length) return Object.fromEntries(entries)
          } catch { if (signal?.aborted) throw signal.reason }
        }
        return provider.models
      },
    },
  }
}
export const _internal = { PROVIDER, PANEL_SITE, GATEWAY_BASE, cookieFromInput, mergeResponseCookies, modelEntry, baseUrl }
