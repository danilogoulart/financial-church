import { useEffect, useState } from 'react'
import { categoryFunds, formatMoney } from '../api'

const fmtDate = (d) => (d ? d.split('-').reverse().join('/') : '')

export default function EventFund() {
  const [funds, setFunds] = useState(null)
  const [open, setOpen] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    categoryFunds().then(setFunds).catch((e) => setError(e.message))
  }, [])

  if (error) return <div className="card"><div className="banner err">{error}</div></div>
  if (!funds) return <div className="card"><span style={{ color: '#999' }}>Carregando...</span></div>

  return (
    <div className="card">
      <h2>Caixa de Eventos / Fundos</h2>
      <small>
        Cada categoria usada em <b>receita e despesa</b> (ex.: Confraternização) vira um fundo.
        <b> Em caixa</b> = arrecadado − gasto (o que ainda está guardado para o evento).
      </small>

      {funds.length === 0 && (
        <div style={{ color: '#999', marginTop: 12 }}>
          Nenhum fundo ainda. Crie uma categoria com o mesmo nome em <b>receita</b> e <b>despesa</b>
          (em Configurações) para controlar um evento/fundo.
        </div>
      )}

      {funds.map((f) => (
        <div key={f.name} style={{ marginTop: 14, border: '1px solid var(--line, #e1e0d9)', borderRadius: 10, padding: 12 }}>
          <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <b style={{ fontSize: 16 }}>{f.name}</b>
            <button className="link-btn" onClick={() => setOpen(open === f.name ? null : f.name)}>
              {open === f.name ? 'ocultar' : 'ver lançamentos'}
            </button>
          </div>
          <div className="kpis" style={{ marginTop: 8 }}>
            <div className="kpi income">Arrecadado<div className="value">{formatMoney(f.receitas)}</div></div>
            <div className="kpi expense">Gasto<div className="value">{formatMoney(f.despesas)}</div></div>
            <div className="kpi balance">Em caixa<div className="value">{formatMoney(f.saldo)}</div></div>
          </div>

          {open === f.name && (
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead>
                  <tr><th>Data</th><th>Tipo</th><th>Quem</th><th style={{ textAlign: 'right' }}>Valor</th></tr>
                </thead>
                <tbody>
                  {f.items.map((it, i) => (
                    <tr key={i}>
                      <td>{fmtDate(it.date)}</td>
                      <td>{it.type}</td>
                      <td>{it.who || '—'}</td>
                      <td style={{ textAlign: 'right', color: it.type === 'Despesa' ? 'var(--expense)' : 'inherit' }}>
                        {it.type === 'Despesa' ? '−' : ''}{formatMoney(it.amount)}
                      </td>
                    </tr>
                  ))}
                  {f.items.length === 0 && <tr><td colSpan="4" style={{ color: '#999' }}>Sem lançamentos.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
