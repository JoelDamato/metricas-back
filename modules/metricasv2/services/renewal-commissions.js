const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

const RECIPIENTS = Object.freeze([
  { person: 'Valeria Calmet', email: 'valecalmet@gmail.com', pct: .065, note: '5% por la venta + 1,5%' },
  { person: 'Gabriela Costarelli', email: 'glcosta.gc11@gmail.com', pct: .015, note: '1,5%' }
]);

function recipientForUser(user) {
  return RECIPIENTS.find(person => person.email === normalize(user?.email));
}

// Follow explicit receipt relations only; another sale by the same client is not a renewal.
function isRenewalReceipt(receipt, byId) {
  const seen = new Set();
  let row = receipt;
  while (row && !seen.has(row.id)) {
    if (row !== receipt && receipt.ghlid && row.ghlid && receipt.ghlid !== row.ghlid) return false;
    if (normalize(row.producto_format).includes('renov')) return true;
    seen.add(row.id);
    if (normalize(row.tipo) !== 'cobranza') return false;
    const relation = String(row.venta_relacionada || row.cobranza_relacionada || '').trim();
    const ids = [...new Set(relation.match(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi) || [])];
    row = byId.get(relation) || (ids.length === 1 ? byId.get(ids[0]) : null);
  }
  return false;
}

function withoutRenewals(rows, config) {
  if (!config.renewalCommissionsEnabled) return rows;
  const byId = new Map(rows.map(row => [String(row.id), row]));
  return rows.filter(row => !isRenewalReceipt(row, byId));
}

module.exports = { RECIPIENTS, recipientForUser, isRenewalReceipt, withoutRenewals };
