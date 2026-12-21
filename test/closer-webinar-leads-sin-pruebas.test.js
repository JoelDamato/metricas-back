const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
// SOL-261221-11: las agendas de prueba no cuentan en los totales (misma regla que closer-report.js).
const sql = fs.readFileSync('supabase/migrations/20261221140000_closer_webinar_leads_sin_pruebas.sql', 'utf8');
const regex = [...sql.matchAll(/~\* '([^']+)'/g)].pop()[1];
const re = new RegExp(regex.replace('\\m', '\\b').replace('\\M', '\\b'), 'i');
test('la vista filtra por nombre u origen de prueba', () => {
  assert.match(sql, /create or replace view public\.closer_webinar_leads/);
  for (const n of ['Prueba Claude 2026-12-04 B', 'Prueba UTM SOL0237', 'Prueba Scalo', 'PRUEBA SCALO NO CONTACTAR', 'Test Test', 'pruebaclaude_1']) assert.ok(re.test(n), n);
  for (const n of ['Daniela Testa', 'Juan Pérez', 'LUCIANO DEMOOR']) assert.ok(!re.test(n), n);
});
