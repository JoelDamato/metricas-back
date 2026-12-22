// Scalito en la central (SOL-261204-24): chat de texto con Scalo + lista de pedidos.
// Cada pedido tiene su hilo (al tocarlo se abre su charla) y se puede dar por terminado (Jota 07-12-2026).
(() => {
  const $ = (id) => document.getElementById(id);
  const API = '/api/metricas/scalito';
  const ESTADOS = {
    recibida: 'Recibido', en_progreso: 'En progreso', esperando_dato: 'Falta un dato', para_probar: 'Para probar',
    esperando_ok: 'Esperando tu ok', activa: 'Activo · en seguimiento', terminada: 'Terminado', cancelada: 'Cancelado'
  };
  const FILTROS = {
    pendientes: ['recibida', 'en_progreso', 'esperando_dato', 'para_probar', 'esperando_ok'],
    vos: ['esperando_dato', 'para_probar', 'esperando_ok'],
    activas: ['activa'],
    terminadas: ['terminada', 'cancelada'],
    todas: null
  };
  let tareas = [], filtro = 'pendientes', limite = 40, quien = null;
  let mensajes = [], temporizador = null;
  let hilo = null; // null = charla general; si no, id del pedido (SOL-…)
  let carga = 0;   // descarta respuestas de un hilo que ya no está abierto
  const CERRADAS = ['terminada', 'cancelada'];
  const tareaDe = (id) => tareas.find((t) => t.id === id) || null;

  const escapar = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plegar = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const formato = (t) => escapar(t)
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<strong>$2</strong>')
    .replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>')
    .replace(/\n/g, '<br>');
  const hora = (f) => {
    const d = new Date(f); const hoy = new Date();
    const h = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    return d.toDateString() === hoy.toDateString() ? h : `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${h}`;
  };
  const fechaCorta = (f) => (f ? new Date(f).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');

  async function pedir(ruta, opciones = {}) {
    const r = await fetch(API + ruta, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opciones });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || 'No se pudo completar la operación.');
    return data;
  }

  // ── pedidos ──
  function pintarTareas() {
    const q = plegar($('buscarTareas').value);
    const estados = FILTROS[filtro];
    const lista = tareas.filter((t) => (quien !== 'mias' || t.mia) && (!estados || estados.includes(t.estado)) && plegar(t.titulo).includes(q));
    $('tareasCuenta').textContent = `${lista.length}`;
    $('listaTareas').innerHTML = lista.length ? lista.slice(0, limite).map((t) => `
      <li><button type="button" class="scalito-tarea${t.id === hilo ? ' is-activo' : ''}" data-id="${escapar(t.id)}" title="Abrir la charla de este pedido">
        <span class="scalito-tarea-titulo">${t.hilo ? '<span class="scalito-tarea-hilo" aria-label="Tiene charla"></span>' : ''}${escapar(t.titulo)}</span>
        <span class="scalito-tarea-pie"><span class="scalito-estado" data-estado="${escapar(t.estado)}">${escapar(ESTADOS[t.estado] || t.estado)}</span><small>${fechaCorta(t.actualizada || t.creada)}</small></span>
      </button></li>`).join('') : '<li class="scalito-vacio">No hay pedidos en este filtro.</li>';
    $('masTareas').hidden = lista.length <= limite;
  }
  async function cargarTareas() {
    try {
      tareas = (await pedir('/tareas')).tareas || [];
      // Por defecto, sólo los pedidos de quien entra; si no tiene ninguno, todos (sin selector).
      const tiene = tareas.some((t) => t.mia);
      $('tareasDeQuien').hidden = !tiene;
      if (quien === null || !tiene) quien = tiene ? 'mias' : 'todos';
      pintarTareas(); pintarHilo();
    }
    catch (e) { $('listaTareas').innerHTML = `<li class="scalito-vacio">${escapar(e.message)}</li>`; }
  }

  // ── hilo abierto ──
  function pintarHilo() {
    const t = hilo ? tareaDe(hilo) : null;
    $('hiloGeneral').classList.toggle('is-activo', !hilo);
    $('hiloVolver').hidden = !hilo;
    $('hiloTitulo').textContent = hilo ? (t?.titulo || hilo) : 'Charla general';
    $('hiloSub').textContent = hilo
      ? `${ESTADOS[t?.estado] || 'Pedido'}${t?.creada ? ' · pedido el ' + fechaCorta(t.creada) : ''} · lo que escribas acá queda en este pedido`
      : 'Pedidos nuevos, consultas y todo lo que no es de un pedido puntual.';
    $('hiloTerminar').hidden = !t || CERRADAS.includes(t.estado);
    $('chatTexto').placeholder = hilo ? 'Escribile a Scalito sobre este pedido…' : 'Escribile a Scalito…';
  }
  function abrirHilo(id) {
    if (id === hilo) return;
    hilo = id; mensajes = [];
    $('chatMensajes').innerHTML = ''; $('chatAviso').textContent = '';
    pintarHilo(); pintarTareas(); cargarMensajes();
    if (window.matchMedia('(max-width:860px)').matches) $('chatTexto').scrollIntoView({ behavior: 'smooth', block: 'end' });
  }
  async function terminar() {
    const t = tareaDe(hilo); if (!t) return;
    if (!window.confirm(`¿Das por terminado el pedido «${t.titulo}»?\n\nQueda registrado que lo cerraste vos. Si después necesitás algo más, escribí en la charla general.`)) return;
    $('hiloTerminar').disabled = true;
    try {
      await pedir(`/tareas/${encodeURIComponent(t.id)}/terminar`, { method: 'POST', body: '{}' });
      t.estado = 'terminada';
      pintarHilo(); pintarTareas(); cargarMensajes(); cargarTareas();
    } catch (e) { $('chatAviso').textContent = e.message; }
    finally { $('hiloTerminar').disabled = false; }
  }

  // ── chat ──
  function pintarMensajes() {
    const caja = $('chatMensajes');
    const abajo = caja.scrollHeight - caja.scrollTop - caja.clientHeight < 80;
    caja.innerHTML = mensajes.length ? mensajes.map((m) => `
      <div class="scalito-msj" data-rol="${escapar(m.rol)}">
        <div class="scalito-burbuja">${formato(m.texto)}</div>
        <small>${m.rol === 'usuario' ? 'Vos' : m.rol === 'sistema' ? 'Aviso' : 'Scalito'} · ${hora(m.fecha)}${m.rol === 'usuario' && m.estado === 'fallo' ? ' · no se pudo procesar' : ''}</small>
      </div>`).join('') : hilo ? `<div class="scalito-bienvenida"><strong>Charla de este pedido</strong><br>Preguntale a Scalito cómo va, mandale un dato que falte o pedile un cambio. Todo lo que hablen queda guardado acá, en el pedido.</div>` : `<div class="scalito-bienvenida"><strong>¡Hola! Soy Scalito, de Scalo.</strong><br>Escribime acá lo que necesites: un cambio, un problema, una consulta o cómo va un pedido. A la izquierda ves tus pedidos y en qué estado están; tocá uno para abrir su charla.</div>`;
    if (abajo || mensajes.at(-1)?.rol === 'usuario') caja.scrollTop = caja.scrollHeight;
    const ultimo = mensajes.at(-1);
    const esperando = ultimo && ultimo.rol === 'usuario' && ['pendiente', 'procesando'].includes(ultimo.estado);
    $('chatEscribiendo').hidden = !esperando;
    return esperando;
  }
  async function cargarMensajes() {
    clearTimeout(temporizador);
    const mia = ++carga;
    let esperando = false;
    try {
      const data = await pedir('/mensajes' + (hilo ? `?tarea=${encodeURIComponent(hilo)}` : ''));
      if (mia !== carga) return;
      mensajes = data.mensajes || [];
      const con = $('scalitoConexion');
      con.dataset.estado = data.conectado ? 'ok' : 'off';
      con.textContent = data.conectado ? 'Scalito conectado' : 'Scalito sin conexión · tu mensaje queda guardado';
      esperando = pintarMensajes();
      $('chatAviso').textContent = '';
    } catch (e) { if (mia !== carga) return; $('chatAviso').textContent = e.message; }
    temporizador = setTimeout(cargarMensajes, esperando ? 3000 : 10000);
  }
  async function enviar(ev) {
    ev?.preventDefault();
    const texto = $('chatTexto').value.trim();
    if (!texto) return;
    $('chatEnviar').disabled = true;
    try {
      const enHilo = hilo;
      const { mensaje } = await pedir('/mensajes', { method: 'POST', body: JSON.stringify({ texto, tarea: enHilo }) });
      $('chatTexto').value = '';
      if (enHilo === hilo) { mensajes.push(mensaje); pintarMensajes(); }
      const t = tareaDe(enHilo); if (t && !t.hilo) { t.hilo = true; pintarTareas(); }
      clearTimeout(temporizador); temporizador = setTimeout(cargarMensajes, 3000);
    } catch (e) { $('chatAviso').textContent = e.message; }
    finally { $('chatEnviar').disabled = false; $('chatTexto').focus(); }
  }

  document.querySelectorAll('.scalito-filtros button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.scalito-filtros button').forEach((x) => x.classList.toggle('is-activo', x === b));
    filtro = b.dataset.filtro; limite = 40; pintarTareas();
  }));
  document.querySelectorAll('#tareasDeQuien button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#tareasDeQuien button').forEach((x) => x.classList.toggle('is-activo', x === b));
    quien = b.dataset.quien; limite = 40; pintarTareas();
  }));
  $('buscarTareas').addEventListener('input', () => { limite = 40; pintarTareas(); });
  $('masTareas').addEventListener('click', () => { limite += 40; pintarTareas(); });
  $('listaTareas').addEventListener('click', (ev) => {
    const b = ev.target.closest('.scalito-tarea'); if (!b) return;
    abrirHilo(b.dataset.id);
  });
  $('hiloGeneral').addEventListener('click', () => abrirHilo(null));
  $('hiloVolver').addEventListener('click', () => abrirHilo(null));
  $('hiloTerminar').addEventListener('click', terminar);
  $('chatForm').addEventListener('submit', enviar);
  $('chatTexto').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) enviar(ev); });

  cargarTareas(); cargarMensajes();
  setInterval(cargarTareas, 60000);
})();
