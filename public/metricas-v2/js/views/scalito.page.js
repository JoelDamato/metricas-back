// Scalito en la central (SOL-261204-24): chat de texto con Scalo + lista de pedidos.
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
  let mensajes = [], ultimaFecha = null, temporizador = null;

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
      <li><button type="button" class="scalito-tarea" data-id="${escapar(t.id)}" data-titulo="${escapar(t.titulo)}" title="Preguntarle a Scalito cómo va">
        <span class="scalito-tarea-titulo">${escapar(t.titulo)}</span>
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
      pintarTareas();
    }
    catch (e) { $('listaTareas').innerHTML = `<li class="scalito-vacio">${escapar(e.message)}</li>`; }
  }

  // ── chat ──
  function pintarMensajes() {
    const caja = $('chatMensajes');
    const abajo = caja.scrollHeight - caja.scrollTop - caja.clientHeight < 80;
    caja.innerHTML = mensajes.length ? mensajes.map((m) => `
      <div class="scalito-msj" data-rol="${escapar(m.rol)}">
        <div class="scalito-burbuja">${formato(m.texto)}</div>
        <small>${m.rol === 'usuario' ? 'Vos' : 'Scalito'} · ${hora(m.fecha)}${m.rol === 'usuario' && m.estado === 'fallo' ? ' · no se pudo procesar' : ''}</small>
      </div>`).join('') : `<div class="scalito-bienvenida"><strong>¡Hola! Soy Scalito, de Scalo.</strong><br>Escribime acá lo que necesites: un cambio, un problema, una consulta o cómo va un pedido. A la izquierda ves todos tus pedidos y en qué estado están; tocá uno para preguntarme por él.</div>`;
    if (abajo || mensajes.at(-1)?.rol === 'usuario') caja.scrollTop = caja.scrollHeight;
    const ultimo = mensajes.at(-1);
    const esperando = ultimo && ultimo.rol === 'usuario' && ['pendiente', 'procesando'].includes(ultimo.estado);
    $('chatEscribiendo').hidden = !esperando;
    return esperando;
  }
  async function cargarMensajes() {
    clearTimeout(temporizador);
    let esperando = false;
    try {
      const data = await pedir('/mensajes');
      mensajes = data.mensajes || [];
      const con = $('scalitoConexion');
      con.dataset.estado = data.conectado ? 'ok' : 'off';
      con.textContent = data.conectado ? 'Scalito conectado' : 'Scalito sin conexión · tu mensaje queda guardado';
      esperando = pintarMensajes();
      $('chatAviso').textContent = '';
    } catch (e) { $('chatAviso').textContent = e.message; }
    temporizador = setTimeout(cargarMensajes, esperando ? 3000 : 10000);
  }
  async function enviar(ev) {
    ev?.preventDefault();
    const texto = $('chatTexto').value.trim();
    if (!texto) return;
    $('chatEnviar').disabled = true;
    try {
      const { mensaje } = await pedir('/mensajes', { method: 'POST', body: JSON.stringify({ texto }) });
      $('chatTexto').value = '';
      mensajes.push(mensaje); pintarMensajes();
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
    $('chatTexto').value = `¿Cómo va el pedido «${b.dataset.titulo}»? (${b.dataset.id})`;
    $('chatTexto').focus();
  });
  $('chatForm').addEventListener('submit', enviar);
  $('chatTexto').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) enviar(ev); });

  cargarTareas(); cargarMensajes();
  setInterval(cargarTareas, 60000);
})();
