const test = require('node:test');
const assert = require('node:assert/strict');

const appointmentDiscordService = require('../modules/ghl/appointment-discord.service');
const appointmentDiscordController = require('../controllers/ghlAppointmentDiscord');
const {
  buildDiscordMessages,
  extractSurveyAnswers,
  getPayloadDiscordWebhookUrl,
  normalizeAppointmentPayload,
  resolveDiscordWebhookUrl,
  selectLatestAppointmentForContact,
  selectLatestSubmission,
  splitBlocks,
  validateAppointment
} = appointmentDiscordService;

test('el webhook de citas entra sin token temporal ni header de autorización', async (t) => {
  t.mock.method(appointmentDiscordService, 'processAppointmentWebhook', async (payload) => ({
    skipped: false,
    appointmentId: payload.appointment_id
  }));

  const req = {
    body: { appointment_id: 'appointment-public-1' },
    headers: {},
    query: {}
  };
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
  let forwardedError = null;

  await appointmentDiscordController.handleAppointmentBooked(req, res, (error) => {
    forwardedError = error;
  });

  assert.equal(forwardedError, null);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    ok: true,
    skipped: false,
    appointmentId: 'appointment-public-1'
  });
});

test('acepta un webhook de Discord distinto en cada payload', () => {
  const url = 'https://discord.com/api/webhooks/123456789/token_de_prueba';
  assert.equal(getPayloadDiscordWebhookUrl({ discord_webhook_url: url }), url);
  assert.equal(resolveDiscordWebhookUrl({ discord_webhook_url: url }, ''), url);
});

test('con contact_id y discord_webhook_url busca toda la cita y la envía enriquecida', async () => {
  const discordWebhookUrl = 'https://discord.com/api/webhooks/987654321/token_de_prueba';
  const customFieldId = 'abcdefghijklmnopqr';
  const requests = [];
  const sent = [];
  const ghlClient = {
    async get(path, options) {
      requests.push({ path, options });
      if (path === '/contacts/contact-simple/appointments') {
        return {
          data: {
            events: [{
              id: 'appointment-simple',
              calendarId: 'calendar-simple',
              assignedUserId: 'closer-simple',
              status: 'confirmed',
              startTime: '2026-09-02T10:00:00-03:00',
              dateAdded: '2026-09-01T14:00:00.000Z'
            }]
          }
        };
      }
      if (path === '/contacts/contact-simple') {
        return { data: { contact: { name: 'Cliente de prueba', email: 'test@example.com', phone: '+5491112345678' } } };
      }
      if (path === '/users/closer-simple') return { data: { name: 'Closer de prueba' } };
      if (path === '/calendars/calendar-simple') return { data: { calendar: { name: 'Agenda de prueba' } } };
      if (path === '/surveys/submissions') {
        return {
          data: {
            submissions: [{
              id: 'submission-simple',
              contactId: 'contact-simple',
              surveyId: 'survey-simple',
              createdAt: '2026-09-01T13:59:00.000Z',
              others: {
                fieldsOriSequance: [customFieldId],
                [customFieldId]: 'Respuesta completa de la postulación'
              }
            }]
          }
        };
      }
      if (path === '/surveys/') return { data: { surveys: [{ id: 'survey-simple', name: 'Encuesta de prueba' }] } };
      if (path === `/locations/location-simple/customFields/${customFieldId}`) {
        return { data: { customField: { id: customFieldId, name: 'Objetivo del cliente' } } };
      }
      throw new Error(`GET inesperado: ${path}`);
    }
  };

  const result = await appointmentDiscordService.processAppointmentWebhook({
    contact_id: 'contact-simple',
    discord_webhook_url: discordWebhookUrl
  }, {
    config: {
      ghlApiKey: 'ghl-test',
      ghlLocationId: 'location-simple',
      ghlApiBase: 'https://example.test',
      discordWebhookUrl: '',
      closerUserIds: new Set(),
      appointmentLookupUserIds: new Set(),
      surveyIds: new Set(['survey-simple'])
    },
    ghlClient,
    postDiscordMessage: async (url, message) => sent.push({ url, message })
  });

  assert.equal(result.notified, true);
  assert.equal(result.appointmentId, 'appointment-simple');
  assert.equal(requests[0].path, '/contacts/contact-simple/appointments');
  assert.equal(requests[0].options.headers.Version, 'v3');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, discordWebhookUrl);
  assert.match(JSON.stringify(sent[0].message), /Cliente de prueba/);
  assert.match(JSON.stringify(sent[0].message), /Closer de prueba/);
  assert.match(JSON.stringify(sent[0].message), /Agenda de prueba/);
  assert.match(JSON.stringify(sent[0].message), /Respuesta completa de la postulación/);
});

test('rechaza destinos que no sean webhooks oficiales de Discord', () => {
  assert.throws(
    () => resolveDiscordWebhookUrl({ discord_webhook_url: 'https://example.com/api/webhooks/123/token' }, ''),
    /webhook HTTPS válido de Discord/
  );
});

test('encuentra la cita creada más recientemente usando únicamente el ID del contacto', () => {
  const selected = selectLatestAppointmentForContact([
    {
      id: 'otra-persona',
      contactId: 'contact-2',
      dateAdded: '2026-08-13T15:00:00Z'
    },
    {
      id: 'anterior',
      contactId: 'contact-1',
      dateAdded: '2026-08-13T14:00:00Z'
    },
    {
      id: 'correcta',
      contactId: 'contact-1',
      dateAdded: '2026-08-13T14:30:00Z'
    }
  ], 'contact-1');

  assert.equal(selected.id, 'correcta');
});

test('normaliza el payload oficial AppointmentCreate de GHL', () => {
  const appointment = normalizeAppointmentPayload({
    type: 'AppointmentCreate',
    locationId: 'location-1',
    appointment: {
      id: 'appointment-1',
      contactId: 'contact-1',
      calendarId: 'calendar-1',
      assignedUserId: 'closer-1',
      startTime: '2026-08-14T10:00:00-03:00'
    }
  });

  assert.equal(appointment.id, 'appointment-1');
  assert.equal(appointment.contactId, 'contact-1');
  assert.equal(appointment.assignedUserId, 'closer-1');
  assert.deepEqual(validateAppointment(appointment, 'location-1'), { skipped: false });
});

test('acepta payload plano para una automatización Custom Webhook de GHL', () => {
  const appointment = normalizeAppointmentPayload({
    location_id: 'location-1',
    appointment_id: 'appointment-1',
    contact_id: 'contact-1',
    calendar_id: 'calendar-1',
    assigned_user_id: 'closer-1',
    start_time: '2026-08-14T10:00:00-03:00'
  });

  assert.equal(appointment.locationId, 'location-1');
  assert.equal(appointment.startTime, '2026-08-14T10:00:00-03:00');
});

test('elige la última submission anterior a la creación de la cita', () => {
  const selected = selectLatestSubmission([
    { id: 'old', createdAt: '2026-08-10T10:00:00.000Z' },
    { id: 'right', createdAt: '2026-08-11T13:39:17.000Z' },
    { id: 'future', createdAt: '2026-08-20T10:00:00.000Z' }
  ], { dateAdded: '2026-08-11T13:39:41.000Z' });

  assert.equal(selected.id, 'right');
});

test('traduce IDs de campos y elimina metadata y tracking de la encuesta', () => {
  const answers = extractSurveyAnswers({
    others: {
      fieldsOriSequance: ['first_name', 'custom-1', 'tracking-1', 'score-1'],
      first_name: 'Lucas',
      'custom-1': 'Necesito ordenar las finanzas',
      'tracking-1': 'paid',
      'score-1': 3,
      signatureHash: 'secreto-técnico',
      ip: '127.0.0.1',
      eventData: { source: 'tracking' }
    }
  }, new Map([
    ['custom-1', { name: '¿Por qué decidís sumarte a esta llamada?' }],
    ['tracking-1', { name: 'utm_medium', fieldKey: 'contact.utm_medium' }],
    ['score-1', { name: 'Score', fieldKey: 'contact.score_score' }]
  ]));

  assert.deepEqual(answers, [
    { key: 'first_name', label: 'Nombre', value: 'Lucas' },
    {
      key: 'custom-1',
      label: '¿Por qué decidís sumarte a esta llamada?',
      value: 'Necesito ordenar las finanzas'
    }
  ]);
});

test('arma mensajes de Discord con cita, closer y respuestas', () => {
  const messages = buildDiscordMessages({
    appointment: {
      id: 'appointment-1',
      contactId: 'contact-1',
      calendarId: 'calendar-1',
      assignedUserId: 'closer-1',
      appointmentStatus: 'confirmed',
      startTime: '2026-08-14T10:00:00-03:00',
      address: 'https://meet.google.com/test'
    },
    contact: { name: 'Lucas Carpi', email: 'lucas@example.com', phone: '+5491112345678' },
    closer: { name: 'Patricia Conti' },
    calendar: { name: 'Postulación MEG' },
    submission: { id: 'submission-1', createdAt: '2026-08-13T12:00:00Z', surveyId: 'survey-1', others: {} },
    survey: { id: 'survey-1', name: '3️⃣ Postulación MEG - VSL UNICO' },
    answers: [{ label: 'Objetivo', value: 'Ordenar la rentabilidad del negocio' }],
    config: { ghlLocationId: 'location-1' }
  });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].embeds.length, 2);
  assert.match(JSON.stringify(messages[0]), /Patricia Conti/);
  assert.match(JSON.stringify(messages[0]), /Lucas Carpi/);
  assert.match(JSON.stringify(messages[0]), /Ordenar la rentabilidad/);
  assert.match(JSON.stringify(messages[0]), /Encuesta completada/);
  assert.doesNotMatch(JSON.stringify(messages[0]), /Entrar a la reunión/);
  assert.doesNotMatch(JSON.stringify(messages[0]), /meet\.google\.com/);
  assert.deepEqual(messages[0].allowed_mentions, { parse: [] });
});

test('incluye invitados de la encuesta como información legible', () => {
  const answers = extractSurveyAnswers({
    others: {
      guests: [
        { name: 'Romina Ferraro', email: 'romina@example.com' },
        { name: 'Darío Loforte', email: 'dario@example.com' }
      ]
    }
  });

  assert.equal(answers[0].label, 'Invitados');
  assert.match(answers[0].value, /Romina Ferraro — romina@example\.com/);
  assert.match(answers[0].value, /Darío Loforte — dario@example\.com/);
});

test('divide encuestas extensas respetando el máximo de descripción', () => {
  const chunks = splitBlocks(['a'.repeat(3000), 'b'.repeat(3000)], 3900);
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every((chunk) => chunk.length <= 3900));
});

test('sin encuesta de GHL toma las respuestas de la ficha (lead de /reservas, SOL-261214-25)', async () => {
  const sent = [];
  const ghlClient = {
    async get(path) {
      if (path === '/contacts/contact-reservas') {
        return { data: { contact: {
          name: 'Lead de reservas',
          customFields: [
            { id: 'auI2TkFngL0NXTEDjMiy', value: ['Reventa mayorista / distribución'] },
            { id: 'PddCUxnULUR7V2KwinRk', value: 'Menos de 10.000 USD al mes' },
            { id: '2sg2SekJNPo7FQMGrGJS', value: 'Solamente con sistema de gestión' },
            { id: 's1ftWyoSj9TTkKdJNNhF', value: 'Entre USD 3.500 y 4.500.' },
            { id: 'zzzzzzzzzzzzzzzzzzzz', value: 'campo que no es del formulario' }
          ]
        } } };
      }
      if (path === '/users/closer-r') return { data: { name: 'Closer R' } };
      if (path === '/calendars/calendar-r') return { data: { calendar: { name: 'Landings - Aplica +' } } };
      if (path === '/surveys/submissions') return { data: { submissions: [] } };
      if (path === '/surveys/') return { data: { surveys: [] } };
      throw new Error(`GET inesperado: ${path}`);
    }
  };
  const result = await appointmentDiscordService.processAppointmentWebhook({
    type: 'AppointmentCreate',
    locationId: 'location-r',
    appointment: {
      id: 'appt-r', contactId: 'contact-reservas', calendarId: 'calendar-r',
      assignedUserId: 'closer-r', startTime: '2026-12-14T11:30:00-03:00', appointmentStatus: 'confirmed'
    }
  }, {
    config: {
      ghlApiKey: 'k', ghlLocationId: 'location-r', ghlApiBase: 'https://example.test',
      discordWebhookUrl: 'https://discord.com/api/webhooks/1/tok', closerUserIds: new Set(),
      appointmentLookupUserIds: new Set(), surveyIds: new Set(['s'])
    },
    ghlClient,
    postDiscordMessage: async (url, message) => sent.push(message)
  });
  assert.equal(result.notified, true);
  const text = JSON.stringify(sent[0]);
  assert.equal(sent[0].embeds.length, 2);
  assert.match(text, /Reventa mayorista/);
  assert.ok(sent[0].embeds[1].description.includes('Menos de 10\\.000 USD al mes'));
  assert.ok(sent[0].embeds[1].description.includes('Entre USD 3\\.500 y 4\\.500'));
  assert.match(text, /Formulario de reservas/);
  assert.doesNotMatch(text, /No completó ninguna/);
  assert.doesNotMatch(text, /campo que no es del formulario/);
});

test('sin encuesta y sin respuestas en la ficha mantiene el aviso simple', () => {
  const messages = buildDiscordMessages({
    appointment: { contactId: 'c', calendarId: 'cal', startTime: '2026-12-14T11:30:00-03:00' },
    contact: { name: 'Sin datos' }, closer: null, calendar: null, submission: null, survey: null,
    answers: appointmentDiscordService.extractContactFormAnswers({ customFields: [] }),
    config: { ghlLocationId: 'loc' }
  });
  assert.equal(messages[0].embeds.length, 1);
  assert.match(JSON.stringify(messages), /No completó ninguna/);
});
