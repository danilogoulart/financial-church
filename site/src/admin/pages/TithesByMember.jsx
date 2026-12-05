import { useEffect, useState } from 'react'
import { currentCompetency, formatMoney, listMembers, memberTithesYear, monthLabel, tithesByMemberMonth } from '../api'
import { APP_NAME, CHURCH_FULL_NAME, CHURCH_ADDRESS } from '../brand'
import { printHtml } from '../printDoc'

const fmtDate = (d) => (d ? d.split('-').reverse().join('/') : '')
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const thisYear = () => new Date().getFullYear()

export default function TithesByMember() {
  const [mode, setMode] = useState('mes') // mes | membro
  return (
    <div className="card">
      <h2>Dízimo por membro</h2>
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <button className={mode === 'mes' ? 'primary' : 'btn ghost'} onClick={() => setMode('mes')}>Por mês (todos)</button>
        <button className={mode === 'membro' ? 'primary' : 'btn ghost'} onClick={() => setMode('membro')}>Por membro (ano todo)</button>
      </div>
      {mode === 'mes' ? <PorMes /> : <PorMembro />}
    </div>
  )
}

function PorMes() {
  const [ym, setYm] = useState(currentCompetency())
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { tithesByMemberMonth(ym).then(setRows).catch((e) => setError(e.message)) }, [ym])

  const filtered = (rows || []).filter((m) => m.name.toLowerCase().includes(search.toLowerCase()))

  function printMember(m) {
    const linhas = m.items.map((i) => `<tr><td>${fmtDate(i.date)}</td><td class="r">${formatMoney(i.amount)}</td></tr>`).join('')
    printHtml('Dízimo - ' + m.name, `
      <h1>${APP_NAME}</h1><div class="muted">${CHURCH_FULL_NAME}</div>
      <h2>Comprovante de contribuição — Dízimo</h2>
      <table style="width:auto"><tr><td><b>Membro</b></td><td>${m.name}</td></tr>
      <tr><td><b>Mês de referência</b></td><td>${monthLabel(ym)}</td></tr>
      <tr><td><b>Data</b></td><td>${fmtDate(m.lastDate)}</td></tr>
      <tr><td><b>Total no mês</b></td><td><b>${formatMoney(m.total)}</b></td></tr></table>
      <h2>Lançamentos</h2><table><tr><th>Data</th><th class="r">Valor</th></tr>${linhas}
      <tr class="tot"><td>Total</td><td class="r">${formatMoney(m.total)}</td></tr></table>
      <div class="muted" style="margin-top:24px">${CHURCH_ADDRESS}</div>`)
  }

  return (
    <>
      <div className="row" style={{ marginTop: 10, alignItems: 'flex-end' }}>
        <div><label>Mês de referência</label><input type="month" value={ym} onChange={(e) => setYm(e.target.value)} /></div>
        <div style={{ flex: 1 }}><label>Buscar membro</label><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Digite um nome..." /></div>
      </div>
      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      {rows && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Membro</th><th style={{ textAlign: 'right' }}>Lanç.</th><th style={{ textAlign: 'right' }}>Última data</th><th style={{ textAlign: 'right' }}>Total no mês</th><th></th></tr></thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td style={{ textAlign: 'right' }}>{m.items.length}</td>
                  <td style={{ textAlign: 'right' }}>{fmtDate(m.lastDate)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{formatMoney(m.total)}</td>
                  <td style={{ textAlign: 'right' }}><button className="link-btn" onClick={() => printMember(m)}>🖨️ imprimir</button></td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan="5" style={{ color: '#999' }}>Nenhum dízimo neste mês.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function PorMembro() {
  const [members, setMembers] = useState([])
  const [memberId, setMemberId] = useState('')
  const [year, setYear] = useState(thisYear())
  const [months, setMonths] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { listMembers().then(setMembers).catch(() => {}) }, [])
  useEffect(() => {
    if (!memberId) { setMonths(null); return }
    memberTithesYear(memberId, String(year)).then(setMonths).catch((e) => setError(e.message))
  }, [memberId, year])

  const member = members.find((m) => m.id === memberId)
  const totalAno = (months || []).reduce((s, m) => s + m.total, 0)

  function printYear() {
    if (!months || !member) return
    const linhas = months.map((m, i) => `<tr><td>${MESES[i]}</td><td>${fmtDate(m.lastDate)}</td><td class="r">${m.total > 0 ? formatMoney(m.total) : '—'}</td></tr>`).join('')
    printHtml('Dízimo ' + year + ' - ' + member.name, `
      <h1>${APP_NAME}</h1><div class="muted">${CHURCH_FULL_NAME}</div>
      <h2>Histórico de dízimo — ${year}</h2>
      <table style="width:auto"><tr><td><b>Membro</b></td><td>${member.name}</td></tr>
      <tr><td><b>Total no ano</b></td><td><b>${formatMoney(totalAno)}</b></td></tr></table>
      <h2>Por mês</h2><table><tr><th>Mês</th><th>Última data</th><th class="r">Total</th></tr>${linhas}
      <tr class="tot"><td>Total ${year}</td><td></td><td class="r">${formatMoney(totalAno)}</td></tr></table>
      <div class="muted" style="margin-top:24px">${CHURCH_ADDRESS}</div>`)
  }

  return (
    <>
      <div className="row" style={{ marginTop: 10, alignItems: 'flex-end' }}>
        <div style={{ flex: 1 }}>
          <label>Membro</label>
          <select value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">Selecione…</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div><label>Ano</label><input type="number" min="2020" max="2100" value={year} onChange={(e) => setYear(Number(e.target.value))} /></div>
      </div>
      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      {months && member && (
        <>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <b>{member.name} — {year}</b>
            <button className="btn" onClick={printYear}>🖨️ imprimir histórico</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table>
              <thead><tr><th>Mês</th><th style={{ textAlign: 'right' }}>Lanç.</th><th style={{ textAlign: 'right' }}>Última data</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
              <tbody>
                {months.map((m, i) => (
                  <tr key={i} style={{ opacity: m.total > 0 ? 1 : 0.5 }}>
                    <td>{MESES[i]}</td>
                    <td style={{ textAlign: 'right' }}>{m.count || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{m.lastDate ? fmtDate(m.lastDate) : '—'}</td>
                    <td style={{ textAlign: 'right' }}>{m.total > 0 ? formatMoney(m.total) : '—'}</td>
                  </tr>
                ))}
                <tr className="tot">
                  <td style={{ fontWeight: 'bold' }}>Total {year}</td>
                  <td></td>
                  <td></td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{formatMoney(totalAno)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
      {!memberId && <small className="muted" style={{ display: 'block', marginTop: 10 }}>Selecione um membro para ver os 12 meses.</small>}
    </>
  )
}
