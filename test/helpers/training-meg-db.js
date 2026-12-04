const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');

async function applyConditionalTextMigration(db) {
  await db.exec(fs.readFileSync(path.join(__dirname, '../../supabase/migrations/20261204170000_training_meg_conditional_text.sql'), 'utf8'));
}

async function applyPrivateGradingMigration(db) {
  await db.exec(fs.readFileSync(path.join(__dirname, '../../supabase/migrations/20261204183000_training_meg_private_grading.sql'), 'utf8'));
}

async function applyDurationMigration(db) {
  await db.exec(fs.readFileSync(path.join(__dirname, '../../supabase/migrations/20261204193000_training_meg_duration_20_minutes.sql'), 'utf8'));
}

async function createMegTestDb({ applyLatest = true, applyGrading = applyLatest, applyDuration = applyLatest } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.metricas_usuarios(id bigint primary key, email text not null, nombre text, activo boolean not null default true);
    insert into public.metricas_usuarios(id,email,nombre)
      select n, 'persona' || n || '@example.test', 'Persona ' || n from generate_series(1,100) n;
    update public.metricas_usuarios set email='leonardoalaniz19@gmail.com' where id=90;
    update public.metricas_usuarios set email='matirandazzo@gmail.com' where id=91;
    update public.metricas_usuarios set activo=false where id=99;
  `);
  await db.exec(fs.readFileSync(path.join(__dirname, '../../supabase/migrations/20261204150000_training_meg_evaluation.sql'), 'utf8'));
  if (applyLatest) await applyConditionalTextMigration(db);
  if (applyGrading) await applyPrivateGradingMigration(db);
  if (applyDuration) await applyDurationMigration(db);
  async function rpc(name, params) {
    if (name === 'training_meg_attempt') {
      return (await db.query('select public.training_meg_attempt($1,$2,$3,$4,$5,$6,$7) as result', [
        params.p_user_id, params.p_action, params.p_questions === undefined ? null : JSON.stringify(params.p_questions),
        params.p_version ?? null, params.p_title ?? null, params.p_answers === undefined ? null : JSON.stringify(params.p_answers), params.p_revision ?? null
      ])).rows[0].result;
    }
    if (name === 'training_meg_review') {
      return (await db.query('select public.training_meg_review($1,$2,$3) as result', [
        params.p_reviewer_id, params.p_id ?? null, params.p_offset ?? 0
      ])).rows[0].result;
    }
    throw new Error(`RPC inesperado: ${name}`);
  }
  // Seed a past attempt without modifying the clock or weakening production rules.
  async function seedExpired(userId, catalog, answers = {}, durationMinutes = applyDuration ? 20 : 30) {
    if (![20, 30].includes(durationMinutes)) throw new Error('Duración de prueba inválida');
    return (await db.query(`with moment as (select clock_timestamp() t)
      insert into public.training_meg_attempts(user_id,user_name,user_email,content_version,title,questions,answers,started_at,deadline_at)
      select id,nombre,email,$2,$3,$4,$5,t-($6*interval '1 minute')-interval '1 minute',t-interval '1 minute'
      from public.metricas_usuarios cross join moment where id=$1 returning id`,
    [userId, catalog.version, catalog.title, JSON.stringify(catalog.questions), JSON.stringify(answers), durationMinutes])).rows[0].id;
  }
  return { db, rpc, seedExpired };
}

module.exports = { createMegTestDb, applyConditionalTextMigration, applyPrivateGradingMigration, applyDurationMigration };
