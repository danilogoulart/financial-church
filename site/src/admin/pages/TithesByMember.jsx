import { useEffect, useState } from 'react'
import { currentCompetency, formatMoney, monthLabel, tithesByMemberMonth } from '../api'
import { APP_NAME, CHURCH_FULL_NAME, CHURCH_ADDRESS } from '../brand'
import { printHtml } from '../printDoc'

const fmtDate = (d) => (d ? d.split('-').reverse().join('/') : '')

export default function TithesByMember() {
  const [ym, setYm] = useState(currentCompetency())
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      setRows(await tithesByMemberMonth(ym))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() /* eslint-disable-next-line */ }, [ym])

  const filtered = (rows || []).filter((m) => m.name.toLowerCase().includes(search.toLowerCase()))
  const totalGeral = (rows || []).reduce((s, m) => s + m.total, 0)

  function printMember(m) {
    const linhas = m.items.map((i) => `<tr><td>${fmtDate(i.date)}</td><td class="r">${formatMoney(i.amount)}</td></tr>`).join('')
    const body = `
      <h1>${APP_NAME}</h1>
      <div class="muted">${CHURCH_FULL_NAME}</div>
      <h2>Comprovante de contribuição — Dízimo</h2>
      <table style="width:auto">
        <tr><td><b>Membro</b></td><td>${m.name}</td></tr>
        <tr><td><b>Mês de referência</b></td><td>${monthLabel(ym)}</td></tr>
        <tr><td><b>Total no mês</b></td><td><b>${formatMoney(m.total)}</b></td></tr>
      </table>
      <h2>Lançamentos</h2>
      <table><tr><th>Data</th><th class="r">Valor</th></tr>${linhas}
        <tr class="tot"><td>Total</td><td class="r">${formatMoney(m.total)}</td></tr></table>
      <div class="muted" style="margin-top:24px">${CHURCH_ADDRESS}</div>
    `
    printHtml('Dízimo - ' + m.name, body)
  }

  return (
    <div className="card">
      <h2>Dízimo por membro (mês)</h2>
      <small>Total de dízimo de cada membro no mês de referência — para o histórico impresso.</small>

      <div className="row" style={{ marginTop: 10, alignItems: 'flex-end' }}>
        <div>
          <label>Mês de referência</label>
          <input type="month" value={ym} onChange={(e) => setYm(e.target.value)} />
        </div>
        <div style={{ flex: 1 }}>
          <label>Buscar membro</label>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Digite um nome..." />
        </div>
      </div>

      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      {loading && <div style={{ color: '#999', marginTop: 10 }}>Carregando...</div>}

      {rows && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Membro</th>
                <th style={{ textAlign: 'right' }}>Lançamentos</th>
                <th style={{ textAlign: 'right' }}>Total no mês</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td style={{ textAlign: 'right' }}>{m.items.length}</td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{formatMoney(m.total)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="link-btn" onClick={() => printMember(m)}>🖨️ imprimir</button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan="4" style={{ color: '#999' }}>Nenhum dízimo de membro neste mês.</td></tr>
              )}
              {filtered.length > 0 && (
                <tr className="tot">
                  <td style={{ fontWeight: 'bold' }}>Total {search ? '(filtrado)' : ''}</td>
                  <td></td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                    {formatMoney(filtered.reduce((s, m) => s + m.total, 0))}
                  </td>
                  <td></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {rows && !search && (
        <small className="muted">Total de dízimos de membros no mês: <b>{formatMoney(totalGeral)}</b></small>
      )}
    </div>
  )
}
