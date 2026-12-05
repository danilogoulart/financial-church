import { supabase } from './supabaseClient'

// ---------- Membros ----------

export async function listMembers() {
  const { data, error } = await supabase
    .from('members')
    .select('id, name')
    .order('name')
  if (error) throw error
  return data
}

export async function listMembersPage(page = 0, size = 20, filters = {}) {
  const from = page * size
  let q = supabase.from('members').select('*', { count: 'exact' })
  if (filters.search) q = q.ilike('name', `%${filters.search}%`)
  if (filters.cargo) q = q.eq('cargo', filters.cargo)
  if (filters.activeOnly) q = q.eq('active', true)
  const { data, count, error } = await q
    .order('created_at', { ascending: false })
    .range(from, from + size - 1)
  if (error) throw error
  return { rows: data, total: count || 0 }
}

// Dízimos (reais) dos últimos 3 meses, por member_id. "Dizimista" = quem deu
// dízimo nesse período (a flag antiga foi aposentada).
async function fetchTither3m() {
  const months = lastNMonths(3) // atual + 2 anteriores
  const today = new Date().toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('transactions')
    .select('member_id, date, amount')
    .eq('type', 'Receita')
    .eq('category', 'Dízimos')
    .eq('off_cash', false)
    .gte('date', months[0] + '-01')
    .lte('date', today)
  if (error) throw error
  return { months, tithes: (data || []).filter((t) => t.member_id) }
}

export async function memberCounts() {
  const base = () => supabase.from('members').select('id', { count: 'exact', head: true })
  const [{ count: total }, { count: active }, { tithes }] = await Promise.all([
    base(),
    base().eq('active', true),
    fetchTither3m()
  ])
  const titherIds = new Set(tithes.map((t) => t.member_id))
  return { total: total || 0, active: active || 0, tithers: titherIds.size }
}

export async function createMember(member) {
  const { data, error } = await supabase
    .from('members')
    .insert(member)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function updateMember(id, fields) {
  const { data, error } = await supabase
    .from('members')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function setMemberActive(id, active) {
  const { error } = await supabase.from('members').update({ active }).eq('id', id)
  if (error) throw error
}

// ---------- Categorias ----------

// Prioridade de exibição das categorias de receita (Dízimos, depois Ofertas).
const INCOME_PRIORITY = { 'Dízimos': 0, 'Ofertas': 1 }

export async function listCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('kind, name')
    .order('name')
  if (error) throw error

  const income = []
  const expense = []
  data.forEach((c) => (c.kind === 'expense' ? expense : income).push(c.name))
  // Dízimos e Ofertas primeiro; o resto em ordem alfabética.
  income.sort((a, b) => {
    const pa = INCOME_PRIORITY[a] ?? 99
    const pb = INCOME_PRIORITY[b] ?? 99
    return pa - pb || a.localeCompare(b)
  })
  return { income, expense }
}

export async function listAllCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id, kind, name')
    .order('kind')
    .order('name')
  if (error) throw error
  return data
}

export async function createCategory(kind, name) {
  const { data, error } = await supabase
    .from('categories')
    .insert({ kind, name: name.trim() })
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function deleteCategory(id) {
  const { error } = await supabase.from('categories').delete().eq('id', id)
  if (error) throw error
}

// ---------- Cargos (classificação do membro) ----------

export async function listCargos() {
  const { data, error } = await supabase.from('cargos').select('id, name, is_worker').order('name')
  if (error) throw error
  return data
}

// Relatório de membros: contagem por cargo (marca ministerial), resumo
// obreiro/membro/congregado (só ativos) e novos membros por ano (por data de entrada).
export async function memberReport() {
  const [membersRes, cargos] = await Promise.all([
    supabase.from('members').select('cargo, active, joined_date'),
    listCargos()
  ])
  if (membersRes.error) throw membersRes.error
  const members = membersRes.data || []
  const workerSet = new Set(cargos.filter((c) => c.is_worker).map((c) => c.name))

  const actives = members.filter((m) => m.active)

  // Contagem por cargo (ativos), marcando os ministeriais.
  const byCargoMap = {}
  actives.forEach((m) => {
    const key = m.cargo || 'Sem cargo'
    byCargoMap[key] = (byCargoMap[key] || 0) + 1
  })
  const byCargo = Object.entries(byCargoMap)
    .map(([cargo, count]) => ({ cargo, count, worker: workerSet.has(cargo) }))
    .sort((a, b) => b.count - a.count || a.cargo.localeCompare(b.cargo))

  // Resumo: obreiro (cargo ministerial) / congregado / membro (demais).
  let obreiro = 0, congregado = 0, membro = 0
  actives.forEach((m) => {
    if (workerSet.has(m.cargo)) obreiro++
    else if (m.cargo === 'Congregado') congregado++
    else membro++
  })

  // Novos membros por ano (todos, pela data de entrada).
  const byYearMap = {}
  members.forEach((m) => {
    const y = (m.joined_date || '').slice(0, 4) || 'Sem data'
    byYearMap[y] = (byYearMap[y] || 0) + 1
  })
  const byYear = Object.entries(byYearMap)
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => (a.year === 'Sem data' ? 1 : b.year === 'Sem data' ? -1 : b.year.localeCompare(a.year)))

  return {
    activeTotal: actives.length,
    total: members.length,
    byCargo,
    summary: { obreiro, membro, congregado },
    byYear
  }
}

export async function listCargoNames() {
  const { data, error } = await supabase.from('cargos').select('name').order('name')
  if (error) throw error
  return data.map((r) => r.name)
}

export async function workerCargoNames() {
  const { data, error } = await supabase.from('cargos').select('name').eq('is_worker', true)
  if (error) throw error
  return data.map((r) => r.name)
}

export async function createCargo(name, isWorker) {
  const { data, error } = await supabase
    .from('cargos')
    .insert({ name: name.trim(), is_worker: !!isWorker })
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function setCargoWorker(id, isWorker) {
  const { error } = await supabase.from('cargos').update({ is_worker: isWorker }).eq('id', id)
  if (error) throw error
}

// Renomeia o cargo e atualiza (cascata) os membros que usam o nome antigo.
export async function renameCargo(id, oldName, newName) {
  const nn = String(newName || '').trim()
  if (!nn) throw new Error('Informe o novo nome.')
  const { error } = await supabase.from('cargos').update({ name: nn }).eq('id', id)
  if (error) throw mapError(error)
  const { error: e2 } = await supabase.from('members').update({ cargo: nn }).eq('cargo', oldName)
  if (e2) throw e2
}

export async function deleteCargo(id) {
  const { error } = await supabase.from('cargos').delete().eq('id', id)
  if (error) throw error
}

// ---------- Ministérios (grupos; um membro pode ter vários) ----------

export async function listMinistries() {
  const { data, error } = await supabase.from('ministries').select('id, name').order('name')
  if (error) throw error
  return data
}

export async function listMinistryNames() {
  const { data, error } = await supabase.from('ministries').select('name').order('name')
  if (error) throw error
  return data.map((r) => r.name)
}

export async function createMinistry(name) {
  const { data, error } = await supabase
    .from('ministries')
    .insert({ name: name.trim() })
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function deleteMinistry(id) {
  const { error } = await supabase.from('ministries').delete().eq('id', id)
  if (error) throw error
}

// ---------- Cultos ----------

export async function listCults() {
  const { data, error } = await supabase
    .from('cults')
    .select('id, name, weekday, start_time, end_time')
    .order('name')
  if (error) throw error
  return data
}

export async function updateCult(id, fields) {
  const { error } = await supabase.from('cults').update(fields).eq('id', id)
  if (error) throw mapError(error)
}

export async function listCultNames() {
  const { data, error } = await supabase.from('cults').select('name').order('name')
  if (error) throw error
  return data.map((r) => r.name)
}

export async function createCult(name) {
  const { data, error } = await supabase
    .from('cults')
    .insert({ name: name.trim() })
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function deleteCult(id) {
  const { error } = await supabase.from('cults').delete().eq('id', id)
  if (error) throw error
}

// ---------- Configurações do site (key/value, leitura pública) ----------

export async function getSiteSettings() {
  const { data, error } = await supabase.from('site_settings').select('key, value')
  if (error) throw error
  const out = {}
  ;(data || []).forEach((r) => { out[r.key] = r.value })
  return out
}

export async function setSiteSettings(obj) {
  const rows = Object.entries(obj).map(([key, value]) => ({ key, value: value ?? '' }))
  const { error } = await supabase.from('site_settings').upsert(rows, { onConflict: 'key' })
  if (error) throw error
}

// ---------- Presença nos cultos (QR) ----------

export async function createAttendanceSession(cult, sessionDate) {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('attendance_sessions')
    .upsert(
      { cult, session_date: sessionDate, active: true, created_by: user?.id || null },
      { onConflict: 'cult,session_date' }
    )
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function listAttendanceSessions() {
  const { data, error } = await supabase
    .from('attendance_sessions')
    .select('*')
    .order('session_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function setAttendanceSessionActive(id, active) {
  const { error } = await supabase.from('attendance_sessions').update({ active }).eq('id', id)
  if (error) throw error
}

export async function deleteAttendanceSession(id) {
  const { error } = await supabase.from('attendance_sessions').delete().eq('id', id)
  if (error) throw error
}

// Membro registra a própria presença (RPC valida sessão aberta).
export async function recordAttendance(sessionId) {
  const { error } = await supabase.rpc('record_attendance', { p_session: sessionId })
  if (error) throw new Error(error.message || 'Falha ao registrar presença.')
}

// QR fixo: registra no culto que estiver acontecendo agora. Retorna {cult, session_date}.
export async function recordAttendanceOpen(token) {
  const { data, error } = await supabase.rpc('record_attendance_open', { p_token: token })
  if (error) throw new Error(error.message || 'Falha ao registrar presença.')
  return Array.isArray(data) ? data[0] : data
}

// Token do QR de presença (só admin/presidencia/secretaria).
export async function getCheckinToken() {
  const { data, error } = await supabase.rpc('get_checkin_token')
  if (error) throw new Error(error.message || 'Falha ao obter o QR.')
  return data
}

export async function regenerateCheckinToken() {
  const { data, error } = await supabase.rpc('regenerate_checkin_token')
  if (error) throw new Error(error.message || 'Falha ao regenerar o QR.')
  return data
}

// Relatório de uma sessão: presentes x faltantes (ativos), marcando obreiros.
export async function attendanceReport(sessionId) {
  const [sessionRes, attRes, membersRes, cargos] = await Promise.all([
    supabase.from('attendance_sessions').select('*').eq('id', sessionId).single(),
    supabase.from('attendance').select('member_id, checked_at').eq('session_id', sessionId),
    supabase.from('members').select('id, name, cargo, active'),
    listCargos()
  ])
  if (sessionRes.error) throw sessionRes.error
  if (attRes.error) throw attRes.error
  if (membersRes.error) throw membersRes.error

  const workerSet = new Set(cargos.filter((c) => c.is_worker).map((c) => c.name))
  const byId = {}
  ;(membersRes.data || []).forEach((m) => { byId[m.id] = m })
  const withWorker = (m) => ({ ...m, worker: workerSet.has(m.cargo) })

  const presentIds = new Set()
  const present = (attRes.data || [])
    .map((a) => {
      presentIds.add(a.member_id)
      const m = byId[a.member_id] || { id: a.member_id, name: '(membro removido)', cargo: null }
      return { ...withWorker(m), checked_at: a.checked_at }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  const absent = (membersRes.data || [])
    .filter((m) => m.active && !presentIds.has(m.id))
    .map(withWorker)
    .sort((a, b) => a.name.localeCompare(b.name))

  const count = (list) => ({
    total: list.length,
    obreiros: list.filter((m) => m.worker).length,
    membros: list.filter((m) => !m.worker).length
  })

  return {
    session: sessionRes.data,
    present,
    absent,
    counts: { present: count(present), absent: count(absent) }
  }
}

// ---------- Portal do membro ----------

// Exclui o membro e o login vinculado (via Edge Function com service_role).
export async function deleteMemberFull(memberId) {
  const { data, error } = await supabase.functions.invoke('admin-delete-member-user', {
    body: { member_id: memberId }
  })
  if (error) throw new Error(error.message || 'Falha ao excluir membro.')
  if (data?.error) throw new Error(data.error)
  return data
}

// Admin cria o login do membro (via Edge Function com service_role).
export async function createMemberUser(memberId, email, password) {
  const { data, error } = await supabase.functions.invoke('admin-create-member-user', {
    body: { member_id: memberId, email, password }
  })
  if (error) throw new Error(error.message || 'Falha ao criar acesso.')
  if (data?.error) throw new Error(friendlyAuthError(data.error))
  return data
}

// Traduz erros comuns do Auth para mensagens claras em português.
function friendlyAuthError(msg) {
  const m = String(msg || '')
  if (/already.*registered|already been registered|email.*exists|duplicate/i.test(m)) {
    return 'Já existe um usuário com este e-mail. Use outro e-mail para este membro.'
  }
  return m
}

// Registro do próprio membro logado.
export async function getMyMember() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data, error } = await supabase.from('members').select('*').eq('user_id', user.id).maybeSingle()
  if (error) throw error
  return data
}

// Contribuições do próprio membro (RLS já restringe ao próprio member_id).
export async function myContributions() {
  const { data, error } = await supabase
    .from('transactions')
    .select('date, type, category, amount, competency')
    .order('date', { ascending: false })
  if (error) throw error
  return data
}

export async function updateMyProfile(fields) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Não autenticado.')
  const { error } = await supabase.from('members').update(fields).eq('user_id', user.id)
  if (error) throw error
}

// Troca o e-mail de login (o próprio membro, ou staff passando memberId).
// Atualiza o Auth + members.email via Edge Function (service_role).
export async function changeEmail(email, memberId = null) {
  const body = memberId ? { email, member_id: memberId } : { email }
  const { data, error } = await supabase.functions.invoke('admin-update-member-email', { body })
  if (error) throw new Error(error.message || 'Falha ao alterar e-mail.')
  if (data?.error) throw new Error(data.error)
  return data
}

// Troca a própria senha (o membro logado).
export async function changeMyPassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) throw new Error(error.message || 'Falha ao alterar a senha.')
}

// ---------- Papéis / usuários ----------

export async function getMyRole() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'consulta'
  const { data, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()
  if (error) return 'consulta'
  return data?.role || 'consulta'
}

export async function listProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, role, active')
    .order('email')
  if (error) throw error
  return data
}

export async function setProfileRole(id, role) {
  const { error } = await supabase.from('profiles').update({ role }).eq('id', id)
  if (error) throw error
}

// Ativa/desativa o acesso de um usuário (bane/desbane no Auth via Edge Function).
export async function setUserActive(userId, active) {
  const { data, error } = await supabase.functions.invoke('admin-set-user-active', {
    body: { user_id: userId, active }
  })
  if (error) throw new Error(error.message || 'Falha ao alterar acesso.')
  if (data?.error) throw new Error(data.error)
  return data
}

// Id do usuário logado (para a UI evitar ações sobre a própria conta).
export async function myUserId() {
  const { data: { user } } = await supabase.auth.getUser()
  return user?.id || null
}

// Acesso do próprio usuário logado (papel + ativo) — usado para barrar no app.
export async function getMyAccess() {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { role: 'consulta', active: true }
  const { data, error } = await supabase
    .from('profiles')
    .select('role, active')
    .eq('id', user.id)
    .single()
  if (error) return { role: 'consulta', active: true }
  return { role: data?.role || 'consulta', active: data?.active !== false }
}

// Papel de acesso de um usuário (para exibir no cadastro do membro).
export async function getProfileRole(userId) {
  if (!userId) return null
  const { data, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  return data?.role || null
}

// Secretaria atribui o papel pelo cadastro do membro (sem admin/presidencia).
// Usa RPC com guarda-corpos (set_member_role).
export async function setMemberRole(memberId, role) {
  const { error } = await supabase.rpc('set_member_role', { p_member_id: memberId, p_role: role })
  if (error) throw error
}

// ---------- Imagens (fotos / assinaturas) + configurações ----------

export async function uploadAsset(file, prefix = '') {
  if (!file) return null
  const safe = file.name.replace(/[^\w.\-]+/g, '_')
  const path = `${prefix}${crypto.randomUUID()}-${safe}`
  const { error } = await supabase.storage.from('photos').upload(path, file)
  if (error) throw error
  return path
}

export async function assetUrl(path) {
  if (!path) return null
  const { data, error } = await supabase.storage.from('photos').createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}

export async function getSettings() {
  const { data, error } = await supabase.from('settings').select('key, value')
  if (error) throw error
  const out = {}
  ;(data || []).forEach((r) => (out[r.key] = r.value))
  return out
}

export async function setSetting(key, value) {
  const { error } = await supabase.from('settings').upsert({ key, value }, { onConflict: 'key' })
  if (error) throw error
}

// ---------- Site / CMS ----------
// Conteúdo público do site (notícias, eventos, estudos). Escrita só admin/editor
// (garantido pela RLS). Imagens vão no bucket público 'site'.

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove acentos
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

// Bucket 'site' é público: sobe e devolve o caminho; a URL é pública (sem assinar).
export async function uploadSiteImage(file, prefix = '') {
  if (!file) return null
  const safe = file.name.replace(/[^\w.\-]+/g, '_')
  const path = `${prefix}${crypto.randomUUID()}-${safe}`
  const { error } = await supabase.storage.from('site').upload(path, file)
  if (error) throw error
  return path
}

export function siteImageUrl(path) {
  if (!path) return null
  const { data } = supabase.storage.from('site').getPublicUrl(path)
  return data.publicUrl
}

// Notícias (site_posts)
export async function listPosts() {
  const { data, error } = await supabase
    .from('site_posts')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createPost(post) {
  const row = { ...post, slug: post.slug?.trim() || slugify(post.title) }
  if (row.published && !row.published_at) row.published_at = new Date().toISOString()
  const { data, error } = await supabase.from('site_posts').insert(row).select().single()
  if (error) throw mapError(error)
  return data
}

export async function updatePost(id, fields) {
  const patch = { ...fields, updated_at: new Date().toISOString() }
  if (patch.published && !patch.published_at) patch.published_at = new Date().toISOString()
  const { data, error } = await supabase.from('site_posts').update(patch).eq('id', id).select().single()
  if (error) throw mapError(error)
  return data
}

export async function deletePost(id) {
  const { error } = await supabase.from('site_posts').delete().eq('id', id)
  if (error) throw error
}

// Eventos (site_events)
export async function listEvents() {
  const { data, error } = await supabase
    .from('site_events')
    .select('*')
    .order('starts_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createEvent(ev) {
  const row = { ...ev, slug: ev.slug?.trim() || slugify(ev.title) }
  const { data, error } = await supabase.from('site_events').insert(row).select().single()
  if (error) throw mapError(error)
  return data
}

export async function updateEvent(id, fields) {
  const patch = { ...fields, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('site_events').update(patch).eq('id', id).select().single()
  if (error) throw mapError(error)
  return data
}

export async function deleteEvent(id) {
  const { error } = await supabase.from('site_events').delete().eq('id', id)
  if (error) throw error
}

// Estudos bíblicos (site_studies)
export async function listStudies() {
  const { data, error } = await supabase
    .from('site_studies')
    .select('*')
    .order('studied_on', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createStudy(study) {
  const { data, error } = await supabase.from('site_studies').insert(study).select().single()
  if (error) throw mapError(error)
  return data
}

export async function updateStudy(id, fields) {
  const patch = { ...fields, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('site_studies').update(patch).eq('id', id).select().single()
  if (error) throw mapError(error)
  return data
}

export async function deleteStudy(id) {
  const { error } = await supabase.from('site_studies').delete().eq('id', id)
  if (error) throw error
}

// Banners quadrados (cultos/campanhas)
export async function listBanners() {
  const { data, error } = await supabase
    .from('site_banners')
    .select('*')
    .order('sort', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createBanner(banner) {
  const { data, error } = await supabase.from('site_banners').insert(banner).select().single()
  if (error) throw mapError(error)
  return data
}

export async function updateBanner(id, fields) {
  const patch = { ...fields, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('site_banners').update(patch).eq('id', id).select().single()
  if (error) throw mapError(error)
  return data
}

export async function deleteBanner(id) {
  const { error } = await supabase.from('site_banners').delete().eq('id', id)
  if (error) throw error
}

// Páginas institucionais (Quem somos, etc.)
export async function listPages() {
  const { data, error } = await supabase
    .from('site_pages')
    .select('*')
    .order('sort', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createPage(page) {
  const row = { ...page, slug: page.slug?.trim() || slugify(page.title) }
  const { data, error } = await supabase.from('site_pages').insert(row).select().single()
  if (error) throw mapError(error)
  return data
}

export async function updatePage(id, fields) {
  const patch = { ...fields, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('site_pages').update(patch).eq('id', id).select().single()
  if (error) throw mapError(error)
  return data
}

export async function deletePage(id) {
  const { error } = await supabase.from('site_pages').delete().eq('id', id)
  if (error) throw error
}

// ---------- Backup ----------

export async function fullBackup() {
  const tables = ['members', 'categories', 'transactions', 'payables', 'recurring_expenses']
  const out = { exported_at: new Date().toISOString() }
  for (const t of tables) {
    const { data, error } = await supabase.from(t).select('*')
    if (error) throw error
    out[t] = data
  }
  return out
}

// ---------- Movimentações ----------

export async function listTransactionsPage(page = 0, size = 20, filters = {}) {
  const from = page * size
  let q = supabase.from('transactions').select('*, member:members(name)', { count: 'exact' })
  if (filters.type) q = q.eq('type', filters.type)
  if (filters.category) q = q.eq('category', filters.category)
  if (filters.payment_method) q = q.eq('payment_method', filters.payment_method)
  if (filters.from) q = q.gte('date', filters.from)
  if (filters.to) q = q.lte('date', filters.to)
  const { data, count, error } = await q
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, from + size - 1)
  if (error) throw error
  return { rows: data, total: count || 0 }
}

export async function createTransaction(transaction) {
  const { data, error } = await supabase
    .from('transactions')
    .insert(transaction)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function updateTransaction(id, fields) {
  const { data, error } = await supabase
    .from('transactions')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function deleteTransaction(id) {
  const { error } = await supabase.from('transactions').delete().eq('id', id)
  if (error) throw error
}

// ---------- Contas a pagar ----------

export async function listPayablesPage(page = 0, size = 20, filters = {}) {
  const from = page * size
  let q = supabase.from('payables').select('*', { count: 'exact' })
  if (filters.status) q = q.eq('status', filters.status)
  if (filters.search) q = q.ilike('description', `%${filters.search}%`)
  if (filters.from) q = q.gte('due_date', filters.from)
  if (filters.to) q = q.lte('due_date', filters.to)
  const { data, count, error } = await q
    .order('due_date', { ascending: false })
    .range(from, from + size - 1)
  if (error) throw error
  return { rows: data, total: count || 0 }
}

export async function createPayable(payable) {
  const { data, error } = await supabase
    .from('payables')
    .insert(payable)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function updatePayable(id, fields) {
  const { data, error } = await supabase
    .from('payables')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function deletePayable(id) {
  const { error } = await supabase.from('payables').delete().eq('id', id)
  if (error) throw error
}

// ---------- Comprovantes (Storage) ----------

export async function uploadReceipt(file) {
  if (!file) return null

  const safeName = file.name.replace(/[^\w.\-]+/g, '_')
  const path = `${crypto.randomUUID()}-${safeName}`

  const { error } = await supabase.storage.from('receipts').upload(path, file)
  if (error) throw error
  return path
}

export async function receiptUrl(path) {
  const { data, error } = await supabase.storage
    .from('receipts')
    .createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}

// URL que força download (Content-Disposition: attachment).
export async function receiptDownloadUrl(path) {
  const { data, error } = await supabase.storage
    .from('receipts')
    .createSignedUrl(path, 3600, { download: true })
  if (error) throw error
  return data.signedUrl
}

// ---------- Saldo por conta (dinheiro x banco) e relatório financeiro ----------

const isCash = (m) => m === 'Dinheiro'

// Saldo ATUAL separando dinheiro (espécie) de conta bancária (PIX/cartão/etc.).
// Movimentações extra-caixa (off_cash) não entram. Método vazio conta como banco.
export async function balanceByAccount() {
  const [{ data: txs, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    supabase.from('transactions').select('type, amount, payment_method').eq('off_cash', false),
    supabase.from('payables').select('amount, payment_method').eq('status', 'Pago')
  ])
  if (e1) throw e1
  if (e2) throw e2
  let cash = 0
  let bank = 0
  const add = (m, delta) => { if (isCash(m)) cash += delta; else bank += delta }
  txs.forEach((t) => add(t.payment_method, t.type === 'Receita' ? Number(t.amount) : -Number(t.amount)))
  pays.forEach((p) => add(p.payment_method, -Number(p.amount)))
  return { cash, bank, total: cash + bank }
}

// Agrupa somando `amount` por uma chave; retorna lista ordenada por total desc.
function sumBy(rows, keyFn) {
  const map = {}
  rows.forEach((r) => {
    const k = keyFn(r) || '(sem)'
    map[k] = (map[k] || 0) + Number(r.amount || 0)
  })
  return Object.entries(map).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total)
}

// Relatório financeiro completo de um período [from, to] (datas ISO).
export async function financialReport(from, to) {
  const [{ data: txs, error: e1 }, { data: paysPaid, error: e2 }, { data: paysDue, error: e3 }, balances] =
    await Promise.all([
      supabase
        .from('transactions')
        .select('date, type, category, cult, payment_method, amount, off_cash, observation, member:members(name)')
        .gte('date', from)
        .lte('date', to)
        .order('date'),
      supabase
        .from('payables')
        .select('description, category, amount, payment_date, payment_method')
        .eq('status', 'Pago')
        .gte('payment_date', from)
        .lte('payment_date', to),
      supabase
        .from('payables')
        .select('description, category, amount, due_date, status')
        .gte('due_date', from)
        .lte('due_date', to)
        .order('due_date'),
      balanceByAccount()
    ])
  if (e1) throw e1
  if (e2) throw e2
  if (e3) throw e3

  const inCash = (txs || []).filter((t) => !t.off_cash)
  const offCash = (txs || []).filter((t) => t.off_cash)
  const incomeRows = inCash.filter((t) => t.type === 'Receita')
  const expTxRows = inCash.filter((t) => t.type === 'Despesa')

  const sum = (rows) => rows.reduce((s, r) => s + Number(r.amount || 0), 0)
  const paidPayTotal = sum(paysPaid || [])
  const expenseTotal = sum(expTxRows) + paidPayTotal
  const incomeTotal = sum(incomeRows)

  // Linhas de despesa unificadas (transações + contas pagas) para agrupar.
  const expenseAll = [
    ...expTxRows.map((t) => ({ ...t, source: 'Movimentação' })),
    ...(paysPaid || []).map((p) => ({
      date: p.payment_date, category: p.category, payment_method: p.payment_method,
      amount: p.amount, description: p.description, source: 'Conta a pagar'
    }))
  ]

  return {
    from,
    to,
    balances,
    income: {
      total: incomeTotal,
      byCategory: sumBy(incomeRows, (r) => r.category),
      byMethod: sumBy(incomeRows, (r) => r.payment_method),
      byCult: sumBy(incomeRows.filter((r) => r.cult), (r) => r.cult),
      rows: incomeRows
    },
    expense: {
      total: expenseTotal,
      byCategory: sumBy(expenseAll, (r) => r.category),
      byMethod: sumBy(expenseAll, (r) => r.payment_method),
      rows: expenseAll
    },
    result: incomeTotal - expenseTotal,
    offCash: { total: sum(offCash), rows: offCash },
    payablesDue: paysDue || [],
    transactions: inCash
  }
}

// Métricas de pessoas para a prestação de contas (sem nomes). Dizimistas = quem
// deu dízimo no período; obreiros = cargos is_worker. Congregado = cargo "Congregado".
export async function financialPeople(from, to) {
  const [{ data: members, error: e1 }, cargos, { data: tithes, error: e2 }] = await Promise.all([
    supabase.from('members').select('id, cargo, active'),
    listCargos(),
    supabase
      .from('transactions')
      .select('member_id')
      .eq('type', 'Receita')
      .eq('category', 'Dízimos')
      .eq('off_cash', false)
      .gte('date', from)
      .lte('date', to)
  ])
  if (e1) throw e1
  if (e2) throw e2

  const workerSet = new Set(cargos.filter((c) => c.is_worker).map((c) => c.name))
  const byId = {}
  ;(members || []).forEach((m) => { byId[m.id] = m })
  const actives = (members || []).filter((m) => m.active)
  const isWorker = (m) => m && workerSet.has(m.cargo)
  const isCong = (m) => m && m.cargo === 'Congregado'

  let obreiros = 0, membros = 0, congregados = 0
  actives.forEach((m) => { if (isWorker(m)) obreiros++; else if (isCong(m)) congregados++; else membros++ })

  const titherIds = new Set((tithes || []).filter((t) => t.member_id).map((t) => t.member_id))
  let obreirosDiz = 0
  titherIds.forEach((id) => { if (isWorker(byId[id])) obreirosDiz++ })

  return {
    ativos: actives.length,
    obreiros,
    membros,
    congregados,
    dizimistas: titherIds.size,
    obreirosDizimistas: obreirosDiz,
    pctDizima: actives.length ? titherIds.size / actives.length : 0,
    pctObreirosDizimam: obreiros ? obreirosDiz / obreiros : 0
  }
}

// Dízimos x Ofertas por mês (últimos n meses) — para o gráfico de evolução.
export async function tithesOfferingsMonthly(n = 6) {
  const months = lastNMonths(n)
  const { data, error } = await supabase
    .from('transactions')
    .select('date, category, amount')
    .eq('type', 'Receita')
    .eq('off_cash', false)
    .in('category', ['Dízimos', 'Ofertas'])
    .gte('date', months[0] + '-01')
  if (error) throw error
  const base = {}
  months.forEach((m) => { base[m] = { month: m, dizimos: 0, ofertas: 0 } })
  ;(data || []).forEach((t) => {
    const m = (t.date || '').slice(0, 7)
    if (!base[m]) return
    if (t.category === 'Dízimos') base[m].dizimos += Number(t.amount)
    else if (t.category === 'Ofertas') base[m].ofertas += Number(t.amount)
  })
  return months.map((m) => base[m])
}

// Faixas de contribuição (anônimo): nº de membros por total de dízimo no período.
export async function contributionBuckets(from, to) {
  const { data, error } = await supabase
    .from('transactions')
    .select('member_id, amount')
    .eq('type', 'Receita')
    .eq('category', 'Dízimos')
    .eq('off_cash', false)
    .gte('date', from)
    .lte('date', to)
  if (error) throw error
  const byMember = {}
  ;(data || []).forEach((t) => {
    if (!t.member_id) return
    byMember[t.member_id] = (byMember[t.member_id] || 0) + Number(t.amount)
  })
  const defs = [
    { label: 'Até R$ 50', test: (v) => v <= 50 },
    { label: 'R$ 50–100', test: (v) => v > 50 && v <= 100 },
    { label: 'R$ 100–200', test: (v) => v > 100 && v <= 200 },
    { label: 'R$ 200–500', test: (v) => v > 200 && v <= 500 },
    { label: 'Acima de R$ 500', test: (v) => v > 500 }
  ]
  const counts = defs.map((d) => ({ label: d.label, value: 0 }))
  Object.values(byMember).forEach((v) => {
    const i = defs.findIndex((d) => d.test(v))
    if (i >= 0) counts[i].value++
  })
  return counts
}

// Caixa de eventos/fundos: categorias que existem como RECEITA e DESPESA ao mesmo
// tempo são tratadas como "fundo" (ex.: Confraternização). Saldo = arrecadado - gasto.
export async function categoryFunds() {
  const [{ data: cats, error: e1 }, { data: txs, error: e2 }] = await Promise.all([
    supabase.from('categories').select('kind, name'),
    supabase.from('transactions').select('type, category, amount, date, observation, member:members(name)').eq('off_cash', false)
  ])
  if (e1) throw e1
  if (e2) throw e2
  const inc = new Set((cats || []).filter((c) => c.kind === 'income').map((c) => c.name))
  const exp = new Set((cats || []).filter((c) => c.kind === 'expense').map((c) => c.name))
  const funds = [...inc].filter((n) => exp.has(n))
  return funds.map((name) => {
    const items = (txs || []).filter((t) => t.category === name)
    const receitas = items.filter((t) => t.type === 'Receita').reduce((s, t) => s + Number(t.amount), 0)
    const despesas = items.filter((t) => t.type === 'Despesa').reduce((s, t) => s + Number(t.amount), 0)
    return {
      name,
      receitas,
      despesas,
      saldo: receitas - despesas,
      items: items.map((t) => ({ date: t.date, type: t.type, amount: Number(t.amount), who: t.member?.name || (t.observation || '').replace(/^Extrato PagBank - |^Confraternização - /, '') }))
        .sort((a, b) => a.date.localeCompare(b.date))
    }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

// Dízimo por membro em um mês de referência (competency; cai no mês da data se vazio).
// Para o histórico impresso de cada membro.
export async function tithesByMemberMonth(ym) {
  const { data, error } = await supabase
    .from('transactions')
    .select('member_id, amount, date, competency, member:members(name)')
    .eq('type', 'Receita')
    .eq('category', 'Dízimos')
    .eq('off_cash', false)
  if (error) throw error
  const inMonth = (t) => (t.competency ? t.competency === ym : (t.date || '').slice(0, 7) === ym)
  const byMember = {}
  ;(data || []).forEach((t) => {
    if (!t.member_id || !inMonth(t)) return
    const b = (byMember[t.member_id] = byMember[t.member_id] || { id: t.member_id, name: t.member?.name || '—', total: 0, items: [] })
    b.total += Number(t.amount)
    b.items.push({ date: t.date, amount: Number(t.amount) })
  })
  return Object.values(byMember)
    .map((m) => {
      const items = m.items.sort((a, b) => a.date.localeCompare(b.date))
      // Última data de dízimo no mês (usada no comprovante quando há mais de um lançamento).
      return { ...m, items, lastDate: items.length ? items[items.length - 1].date : null }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

// Progresso de quitação do terreno (da recorrente parcelada "terreno").
export async function landPaymentProgress() {
  const [{ data: rec, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    supabase.from('recurring_expenses').select('amount, installments_total, due_day').ilike('description', '%terreno%').limit(1),
    supabase.from('payables').select('amount, status, competency, due_date').ilike('category', '%terreno%')
  ])
  if (e1) throw e1
  if (e2) throw e2
  const r = rec && rec[0]
  if (!r) return null
  const total = Number(r.amount) * (r.installments_total || 0)
  const pagas = (pays || []).filter((p) => p.status === 'Pago')
  const pago = pagas.reduce((s, p) => s + Number(p.amount), 0)
  return {
    total, pago, falta: total - pago, pct: total ? pago / total : 0,
    valorParcela: Number(r.amount), parcelasTotal: r.installments_total || 0,
    parcelasPagas: pagas.length, parcelasFaltam: (r.installments_total || 0) - pagas.length
  }
}

// Fidelidade no dízimo: quantos membros dizimaram em TODOS os últimos 3 e 6 meses.
export async function tithingFidelity() {
  const m6 = previousMonths(6) // meses fechados (exclui o mês atual, que está incompleto)
  const m3 = m6.slice(3)
  const [{ data, error }, { count }] = await Promise.all([
    supabase.from('transactions').select('member_id, date, competency').eq('type', 'Receita').eq('category', 'Dízimos').eq('off_cash', false),
    supabase.from('members').select('id', { count: 'exact', head: true }).eq('active', true)
  ])
  if (error) throw error
  const byMember = {}
  ;(data || []).forEach((t) => {
    if (!t.member_id) return
    const m = t.competency || (t.date || '').slice(0, 7)
    ;(byMember[t.member_id] = byMember[t.member_id] || new Set()).add(m)
  })
  const fieis = (ms) => Object.values(byMember).filter((set) => ms.every((m) => set.has(m))).length
  return { fieis3: fieis(m3), fieis6: fieis(m6), ativos: count || 0, meses3: m3, meses6: m6 }
}

// Dízimo de UM membro nos 12 meses de um ano (para o histórico anual impresso).
export async function memberTithesYear(memberId, year) {
  const { data, error } = await supabase
    .from('transactions')
    .select('amount, date, competency')
    .eq('type', 'Receita')
    .eq('category', 'Dízimos')
    .eq('off_cash', false)
    .eq('member_id', memberId)
  if (error) throw error
  const months = Array.from({ length: 12 }, (_, i) => ({ ym: `${year}-${String(i + 1).padStart(2, '0')}`, total: 0, count: 0, items: [] }))
  ;(data || []).forEach((t) => {
    const ym = t.competency || (t.date || '').slice(0, 7)
    if (!ym.startsWith(year + '-')) return
    const idx = Number(ym.slice(5, 7)) - 1
    if (idx < 0 || idx > 11) return
    months[idx].total += Number(t.amount)
    months[idx].count++
    months[idx].items.push({ date: t.date, amount: Number(t.amount) })
  })
  // Última data de dízimo de cada mês (quando há mais de um lançamento).
  months.forEach((m) => {
    m.items.sort((a, b) => a.date.localeCompare(b.date))
    m.lastDate = m.items.length ? m.items[m.items.length - 1].date : null
  })
  return months
}

// Link compartilhável válido por 7 dias (para enviar a contador/auditor).
export async function receiptShareUrl(path) {
  const { data, error } = await supabase.storage
    .from('receipts')
    .createSignedUrl(path, 7 * 24 * 3600)
  if (error) throw error
  return data.signedUrl
}

// ---------- Dashboard ----------

// Totais do período [from, to] (YYYY-MM-DD). Sem args = todo o histórico.
// Receitas/despesas/categorias são filtradas pelo período; "contas em
// aberto" é sempre o retrato atual (não depende do período).
export async function dashboardTotals(from, to) {
  const [{ data: txs, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    supabase.from('transactions').select('type, category, amount, date').eq('off_cash', false),
    supabase.from('payables').select('status, amount, category, payment_date')
  ])
  if (e1) throw e1
  if (e2) throw e2

  const inRange = (d) => (!from || (d && d >= from)) && (!to || (d && d <= to))

  let totalIncome = 0
  let totalExpense = 0
  const incomeByCategory = {}
  const expenseByCategory = {}

  const addExpense = (category, amount) => {
    totalExpense += amount
    const key = category || '(sem categoria)'
    expenseByCategory[key] = (expenseByCategory[key] || 0) + amount
  }

  txs.forEach((t) => {
    if (!inRange(t.date)) return
    const amount = Number(t.amount) || 0
    if (t.type === 'Receita') {
      totalIncome += amount
      const key = t.category || '(sem categoria)'
      incomeByCategory[key] = (incomeByCategory[key] || 0) + amount
    } else {
      addExpense(t.category, amount)
    }
  })

  let payableOpen = 0
  let payableOpenCount = 0
  let payablePaid = 0

  pays.forEach((p) => {
    const amount = Number(p.amount) || 0
    if (p.status === 'Pago') {
      if (!inRange(p.payment_date)) return
      payablePaid += amount
      // Conta paga entra como despesa nos gráficos/relatórios.
      addExpense(p.category, amount)
    } else {
      // Em aberto: retrato atual, independente do período.
      payableOpen += amount
      payableOpenCount++
    }
  })

  return {
    totalIncome,
    totalExpense,
    balance: totalIncome - totalExpense,
    incomeByCategory,
    expenseByCategory,
    payableOpen,
    payableOpenCount,
    payablePaid
  }
}

// ---------- util ----------

function mapError(error) {
  if (error.code === '23505') {
    // unique_violation
    const msg = String(error.message)
    if (msg.includes('members_name_unique')) {
      return new Error('Já existe um membro com esse nome.')
    }
    if (msg.includes('members_email_unique')) {
      return new Error('Já existe um membro com esse e-mail.')
    }
    if (msg.includes('categories_kind_name_unique')) {
      return new Error('Essa categoria já existe.')
    }
    if (msg.includes('cargos')) {
      return new Error('Esse cargo já existe.')
    }
    if (msg.includes('ministries')) {
      return new Error('Esse ministério já existe.')
    }
    if (msg.includes('cults')) {
      return new Error('Esse culto já existe.')
    }
    return new Error('Registro duplicado.')
  }
  return new Error(error.message || 'Erro ao salvar.')
}

export function formatMoney(value) {
  return (Number(value) || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  })
}

// ---------- Marcar conta como paga ----------

export async function markPayablePaid(id, paymentMethod = 'PIX') {
  const today = new Date().toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('payables')
    .update({ status: 'Pago', payment_date: today, payment_method: paymentMethod })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

// ---------- Despesas recorrentes (fixas / parceladas) ----------

export async function listRecurring() {
  const { data, error } = await supabase
    .from('recurring_expenses')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createRecurring(rec) {
  const { data, error } = await supabase
    .from('recurring_expenses')
    .insert(rec)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

export async function setRecurringActive(id, active) {
  const { error } = await supabase
    .from('recurring_expenses')
    .update({ active })
    .eq('id', id)
  if (error) throw error
}

export async function updateRecurring(id, fields) {
  const { data, error } = await supabase
    .from('recurring_expenses')
    .update(fields)
    .eq('id', id)
    .select()
    .single()
  if (error) throw mapError(error)
  return data
}

// ---------- Geração das contas do mês ----------

export async function monthGenerated(competency) {
  const { count, error } = await supabase
    .from('payables')
    .select('id', { count: 'exact', head: true })
    .eq('competency', competency)
    .not('recurring_id', 'is', null)
  if (error) throw error
  return (count || 0) > 0
}

// Cria as Contas a Pagar do mês a partir das recorrentes vigentes.
// Idempotente: não duplica o que já foi gerado para o mês.
export async function generateMonthPayables(competency) {
  const { data: recs, error } = await supabase.from('recurring_expenses').select('*')
  if (error) throw error

  const target = compIndex(competency)
  const applicable = []

  recs.forEach((r) => {
    const start = compIndex(r.start_competency)
    if (target < start) return
    if (r.kind === 'fixa') {
      if (r.active) applicable.push({ r, parcela: null })
    } else {
      const parcela = target - start + 1
      if (parcela >= 1 && parcela <= (r.installments_total || 0)) {
        applicable.push({ r, parcela })
      }
    }
  })

  if (applicable.length === 0) return { created: 0, skipped: 0 }

  const { data: existing, error: e2 } = await supabase
    .from('payables')
    .select('recurring_id')
    .eq('competency', competency)
    .not('recurring_id', 'is', null)
  if (e2) throw e2
  const done = new Set((existing || []).map((p) => p.recurring_id))

  const rows = applicable
    .filter(({ r }) => !done.has(r.id))
    .map(({ r, parcela }) => ({
      description: parcela
        ? `${r.description} (Parcela ${parcela}/${r.installments_total})`
        : r.description,
      category: r.category,
      amount: r.amount,
      due_date: `${competency}-${String(Math.min(r.due_day, 28)).padStart(2, '0')}`,
      status: 'Em aberto',
      recurring_id: r.id,
      competency
    }))

  if (rows.length === 0) return { created: 0, skipped: applicable.length }

  const { error: e3 } = await supabase.from('payables').insert(rows)
  if (e3) throw e3

  return { created: rows.length, skipped: applicable.length - rows.length }
}

// ---------- Relatórios ----------

// Dizimistas: em quantos dos 3 meses anteriores ao mês atual houve dízimo.
export async function tithersLast3Months() {
  const { months, tithes } = await fetchTither3m()

  // member_id -> { 'YYYY-MM': soma dos dízimos no mês }
  const byMember = {}
  tithes.forEach((t) => {
    const mm = (t.date || '').slice(0, 7)
    const map = (byMember[t.member_id] = byMember[t.member_id] || {})
    map[mm] = (map[mm] || 0) + (Number(t.amount) || 0)
  })

  const ids = Object.keys(byMember)
  const { data: members, error } = await supabase
    .from('members')
    .select('id, name')
    .in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
  if (error) throw error
  const nameById = {}
  ;(members || []).forEach((m) => { nameById[m.id] = m.name })

  const rows = ids.map((id) => {
    const map = byMember[id]
    const perMonth = months.map((mm) => map[mm] || 0)
    return {
      id,
      name: nameById[id] || '—',
      perMonth,
      total: perMonth.reduce((s, v) => s + v, 0),
      monthsTithed: perMonth.filter((v) => v > 0).length
    }
  })

  // Maiores dizimistas primeiro.
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))

  return { months, rows }
}

// Receita agrupada por culto e por forma de pagamento.
export async function incomeBreakdowns() {
  const { data, error } = await supabase
    .from('transactions')
    .select('cult, payment_method, amount')
    .eq('type', 'Receita')
    .eq('off_cash', false)
  if (error) throw error

  const byCult = {}
  const byPayment = {}
  data.forEach((t) => {
    const amt = Number(t.amount) || 0
    const c = t.cult || '(sem culto)'
    const p = t.payment_method || '(sem forma)'
    byCult[c] = (byCult[c] || 0) + amt
    byPayment[p] = (byPayment[p] || 0) + amt
  })
  return { byCult, byPayment }
}

// Receitas extra-caixa (iniciativas/eventos) agrupadas por ministério.
export async function offCashReport() {
  const { data, error } = await supabase
    .from('transactions')
    .select('date, ministry, category, amount, observation')
    .eq('type', 'Receita')
    .eq('off_cash', true)
    .order('date', { ascending: false })
  if (error) throw error

  const byMinistry = {}
  let total = 0
  data.forEach((t) => {
    const amt = Number(t.amount) || 0
    total += amt
    const m = t.ministry || '(sem ministério)'
    byMinistry[m] = (byMinistry[m] || 0) + amt
  })
  return { byMinistry, total, rows: data }
}

// Ofertas por semana do mês ('YYYY-MM'). Semana 1 = dias 1–7, Semana 2 = 8–14, etc.
export async function offeringsByWeek(competency) {
  const [y, m] = competency.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  const from = `${competency}-01`
  const to = `${competency}-${String(lastDay).padStart(2, '0')}`

  const { data, error } = await supabase
    .from('transactions')
    .select('date, amount')
    .eq('type', 'Receita')
    .eq('category', 'Ofertas')
    .eq('off_cash', false)
    .gte('date', from)
    .lte('date', to)
  if (error) throw error

  const weeks = {}
  let total = 0
  data.forEach((t) => {
    const day = Number((t.date || '').slice(8, 10)) || 1
    const w = Math.min(Math.ceil(day / 7), 5)
    const amt = Number(t.amount) || 0
    weeks[w] = (weeks[w] || 0) + amt
    total += amt
  })

  const numWeeks = Math.ceil(lastDay / 7)
  const rows = []
  for (let w = 1; w <= numWeeks; w++) rows.push({ week: w, total: weeks[w] || 0 })
  return { rows, total }
}

// Obreiros que NÃO deram dízimo nos últimos 3 meses (derivado das movimentações).
export async function nonTitherWorkers() {
  const workers = await workerCargoNames()
  if (workers.length === 0) return []
  const [{ data, error }, { tithes }] = await Promise.all([
    supabase
      .from('members')
      .select('id, name, cargo, phone')
      .eq('active', true)
      .in('cargo', workers)
      .order('name'),
    fetchTither3m()
  ])
  if (error) throw error
  const titherIds = new Set(tithes.map((t) => t.member_id))
  return (data || []).filter((m) => !titherIds.has(m.id))
}

// ---------- Série mensal (gráfico receitas x despesas) ----------

export async function monthlySeries(n = 6) {
  const months = lastNMonths(n)

  const [{ data: txs, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    supabase.from('transactions').select('type, amount, date').eq('off_cash', false),
    supabase.from('payables').select('amount, payment_date').eq('status', 'Pago')
  ])
  if (e1) throw e1
  if (e2) throw e2

  const base = {}
  months.forEach((m) => (base[m] = { month: m, income: 0, expense: 0 }))

  txs.forEach((t) => {
    const row = base[(t.date || '').slice(0, 7)]
    if (!row) return
    const amount = Number(t.amount) || 0
    if (t.type === 'Receita') row.income += amount
    else row.expense += amount
  })

  pays.forEach((p) => {
    const row = base[(p.payment_date || '').slice(0, 7)]
    if (row) row.expense += Number(p.amount) || 0
  })

  return months.map((m) => base[m])
}

// ---------- Alertas de contas (vencidas / a vencer) ----------

export async function payableAlerts(days = 7) {
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const limitDate = new Date(now.getTime() + days * 86400000).toISOString().slice(0, 10)

  const { data, error } = await supabase
    .from('payables')
    .select('id, description, amount, due_date')
    .neq('status', 'Pago')
    .order('due_date')
  if (error) throw error

  const overdue = data.filter((p) => p.due_date && p.due_date < today)
  const soon = data.filter((p) => p.due_date && p.due_date >= today && p.due_date <= limitDate)
  const sum = (arr) => arr.reduce((s, p) => s + Number(p.amount), 0)

  return {
    days,
    overdue,
    soon,
    overdueTotal: sum(overdue),
    soonTotal: sum(soon)
  }
}

// ---------- Projeção de caixa (forecast) ----------

// Projeta os próximos n meses: despesas conhecidas (recorrentes + parcelas
// + contas avulsas em aberto) e receita estimada pela média dos 3 meses
// anteriores; devolve o saldo projetado acumulado a partir do caixa atual.
export async function forecast(n = 3) {
  const [{ data: recs, error: e1 }, { data: pays, error: e2 }, { data: txs, error: e3 }] =
    await Promise.all([
      supabase.from('recurring_expenses').select('*'),
      supabase.from('payables').select('status, amount, due_date, recurring_id'),
      supabase.from('transactions').select('type, amount, date').eq('off_cash', false)
    ])
  if (e1) throw e1
  if (e2) throw e2
  if (e3) throw e3

  // Saldo atual em caixa (histórico completo).
  let currentBalance = 0
  txs.forEach((t) => {
    currentBalance += t.type === 'Receita' ? Number(t.amount) : -Number(t.amount)
  })
  pays.forEach((p) => {
    if (p.status === 'Pago') currentBalance -= Number(p.amount)
  })

  // Receita média dos 3 meses anteriores.
  const avgMonths = previousMonths(3)
  const incomeByMonth = {}
  txs.forEach((t) => {
    if (t.type !== 'Receita') return
    const m = (t.date || '').slice(0, 7)
    if (!avgMonths.includes(m)) return
    incomeByMonth[m] = (incomeByMonth[m] || 0) + Number(t.amount)
  })
  const avgIncome =
    avgMonths.reduce((s, m) => s + (incomeByMonth[m] || 0), 0) / avgMonths.length

  const months = nextNMonths(n)
  let balance = currentBalance

  const rows = months.map((month) => {
    const idx = compIndex(month)
    let expense = 0

    // Recorrentes previstas (fixas vigentes + parcelas no intervalo).
    recs.forEach((r) => {
      const start = compIndex(r.start_competency)
      if (idx < start) return
      if (r.kind === 'fixa') {
        if (r.active) expense += Number(r.amount)
      } else {
        const parcela = idx - start + 1
        if (parcela >= 1 && parcela <= (r.installments_total || 0)) expense += Number(r.amount)
      }
    })

    // Contas avulsas (não recorrentes) em aberto com vencimento no mês.
    pays.forEach((p) => {
      if (p.status === 'Pago' || p.recurring_id) return
      if ((p.due_date || '').slice(0, 7) !== month) return
      expense += Number(p.amount)
    })

    balance += avgIncome - expense
    return { month, income: avgIncome, expense, balance }
  })

  return { currentBalance, avgIncome, rows }
}

// ---------- Livro Caixa ----------

// Movimentos de caixa (receitas + despesas de Movimentações + contas pagas)
// em ordem cronológica, com saldo anterior e saldo acumulado no período.
export async function cashBook(from, to) {
  const [{ data: txs, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
    supabase
      .from('transactions')
      .select('date, type, amount, category, observation, receipt_path')
      .eq('off_cash', false),
    supabase
      .from('payables')
      .select('payment_date, amount, category, description, receipt_path')
      .eq('status', 'Pago')
  ])
  if (e1) throw e1
  if (e2) throw e2

  const all = []

  txs.forEach((t) => {
    all.push({
      date: t.date,
      kind: t.type === 'Receita' ? 'Entrada' : 'Saída',
      description: t.observation || t.category || t.type,
      category: t.category || '',
      amount: t.type === 'Receita' ? Number(t.amount) : -Number(t.amount),
      receipt_path: t.receipt_path || null
    })
  })

  pays.forEach((p) => {
    all.push({
      date: p.payment_date,
      kind: 'Saída',
      description: p.description,
      category: p.category || '',
      amount: -Number(p.amount),
      receipt_path: p.receipt_path || null
    })
  })

  all.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  const opening = all
    .filter((e) => from && e.date < from)
    .reduce((s, e) => s + e.amount, 0)

  let balance = opening
  let totalIn = 0
  let totalOut = 0
  const entries = []

  all.forEach((e) => {
    if (from && e.date < from) return
    if (to && e.date > to) return
    balance += e.amount
    if (e.amount >= 0) totalIn += e.amount
    else totalOut += -e.amount
    entries.push({ ...e, balance })
  })

  return { opening, entries, totalIn, totalOut, closing: balance }
}

// ---------- Competência (YYYY-MM) ----------

function compIndex(competency) {
  const [y, m] = String(competency).split('-').map(Number)
  return y * 12 + (m - 1)
}

function indexToComp(index) {
  const y = Math.floor(index / 12)
  const m = (index % 12) + 1
  return `${y}-${String(m).padStart(2, '0')}`
}

export function currentCompetency() {
  return new Date().toISOString().slice(0, 7)
}

export function lastNMonths(n) {
  const end = compIndex(currentCompetency())
  const out = []
  for (let i = n - 1; i >= 0; i--) out.push(indexToComp(end - i))
  return out
}

export function previousMonths(n) {
  const end = compIndex(currentCompetency()) - 1
  const out = []
  for (let i = n - 1; i >= 0; i--) out.push(indexToComp(end - i))
  return out
}

export function nextNMonths(n) {
  const start = compIndex(currentCompetency())
  const out = []
  for (let i = 1; i <= n; i++) out.push(indexToComp(start + i))
  return out
}

export function monthLabel(competency) {
  const names = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  const [y, m] = String(competency).split('-')
  return `${names[Number(m) - 1]}/${y.slice(2)}`
}
