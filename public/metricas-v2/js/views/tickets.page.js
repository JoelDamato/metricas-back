(() => {
  const $ = id => document.getElementById(id);
  const API = '/api/metricas/tickets';
  const STATUSES = ['Abierto', 'En progreso', 'Resuelto', 'Cerrado'];
  const PAGE_SIZE = 30;
  const filterIds = ['searchTickets', 'clientFilter', 'statusFilter', 'areaFilter'];
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const folded = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const areaLabel = area => area === 'Csm' ? 'CSM' : area;
  const pendingStatus = new Set();
  let tickets = [];
  let canManage = false;
  let limit = PAGE_SIZE;
  let revision = 0;
  let previewUrl;

  async function request(path = '', options = {}) {
    const response = await fetch(API + path, { credentials: 'same-origin', ...options });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.message || 'No se pudo completar la operación. Volvé a intentar.');
    return data;
  }

  function ticketRow(ticket, open) {
    const { id, subject, client, area, author, createdAt, status, detail, hasImage } = ticket;
    const imageUrl = API + '/' + encodeURIComponent(id) + '/image';
    const date = new Date(createdAt).toLocaleDateString('es-AR');
    const statusOptions = STATUSES.map(value =>
      '<option' + (value === status ? ' selected' : '') + '>' + value + '</option>'
    ).join('');
    return [
      '<details class="ticket-row" data-id="' + escape(id) + '"' + (open ? ' open' : '') + '>',
      '<summary><span class="ticket-row-title"><strong>' + escape(subject) + '</strong>',
      '<small>' + escape(client) + ' · ' + escape(areaLabel(area)) + '</small></span>',
      '<span class="ticket-status" data-status="' + escape(status) + '">' + escape(status) + '</span>',
      '<span class="ticket-row-arrow" aria-hidden="true">›</span></summary>',
      '<div class="ticket-expanded"><p class="ticket-meta">' + escape(author) + ' · ' + escape(date) + '</p>',
      '<p class="ticket-detail">' + escape(detail) + '</p>',
      hasImage ? '<a href="' + imageUrl + '" target="_blank" rel="noopener"><img class="ticket-attachment" loading="lazy" src="' + imageUrl + '" alt="Imagen adjunta"></a>' : '',
      canManage ? '<label class="ticket-state-edit">Actualizar estado<select data-ticket="' + escape(id) + '"' +
        (pendingStatus.has(id) ? ' disabled' : '') + '>' + statusOptions + '</select></label>' : '',
      '</div></details>'
    ].join('');
  }

  function render() {
    const [query, client, status, area] = filterIds.map(id => $(id).value);
    const search = folded(query);
    const filtered = tickets.filter(ticket =>
      (!client || ticket.clientKey === client) &&
      (!status || ticket.status === status) &&
      (!area || ticket.area === area) &&
      folded([ticket.subject, ticket.detail, ticket.author].join(' ')).includes(search)
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

    const expanded = new Set(Array.from($('ticketList').querySelectorAll('details[open]'), row => row.dataset.id));
    $('ticketCount').textContent = filtered.length + (filtered.length === 1 ? ' ticket' : ' tickets');
    const emptyMessage = tickets.length
      ? 'No hay tickets que coincidan con los filtros.'
      : 'Todavía no hay tickets. Usá el formulario para abrir una solicitud.';
    $('ticketList').innerHTML = filtered.length
      ? filtered.slice(0, limit).map(ticket => ticketRow(ticket, expanded.has(ticket.id))).join('')
      : '<p class="ticket-empty">' + emptyMessage + '</p>';
    $('loadMoreTickets').hidden = filtered.length <= limit;
  }

  async function load() {
    $('refreshTickets').disabled = true;
    $('listMessage').textContent = 'Cargando tickets…';
    try {
      let startedAt;
      let data;
      do {
        startedAt = revision;
        data = await request();
      } while (startedAt !== revision);
      tickets = data.tickets;
      canManage = data.canManage;
      render();
      $('listMessage').textContent = '';
    } catch (error) {
      $('listMessage').textContent = error.message;
    } finally {
      $('refreshTickets').disabled = false;
    }
  }

  function clearImage() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    $('image').value = '';
    $('imagePreview').hidden = true;
    $('imagePreview').removeAttribute('src');
    $('removeImage').hidden = true;
  }

  $('image').addEventListener('change', () => {
    const file = $('image').files[0];
    if (!file) return clearImage();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      clearImage();
      $('formMessage').textContent = 'Elegí una imagen PNG, JPG o WebP de hasta 5 MB.';
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    $('imagePreview').src = previewUrl;
    $('imagePreview').hidden = false;
    $('removeImage').hidden = false;
    $('formMessage').textContent = '';
  });
  $('removeImage').addEventListener('click', clearImage);

  $('ticketForm').addEventListener('submit', async event => {
    event.preventDefault();
    if ($('submitTicket').disabled) return;
    $('submitTicket').disabled = true;
    $('formMessage').textContent = 'Guardando ticket…';
    try {
      const body = new FormData(event.currentTarget);
      if (!$('image').files.length) body.delete('image');
      const { ticket } = await request('', { method: 'POST', body });
      revision++;
      tickets = [ticket, ...tickets.filter(item => item.id !== ticket.id)];
      for (const id of filterIds) $(id).value = '';
      limit = PAGE_SIZE;
      render();
      $('ticketForm').reset();
      clearImage();
      $('formMessage').textContent = 'Ticket creado. Ya está en el listado del equipo.';
    } catch (error) {
      $('formMessage').textContent = error.message;
    } finally {
      $('submitTicket').disabled = false;
    }
  });

  $('ticketList').addEventListener('change', async event => {
    const select = event.target;
    const id = select.dataset.ticket;
    if (!id || pendingStatus.has(id)) return;
    pendingStatus.add(id);
    select.disabled = true;
    try {
      const { ticket } = await request('/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: select.value })
      });
      revision++;
      tickets = tickets.map(item => item.id === id ? ticket : item);
      $('listMessage').textContent = 'Estado actualizado.';
    } catch (error) {
      $('listMessage').textContent = error.message;
    } finally {
      pendingStatus.delete(id);
      render();
      $('ticketList').querySelector('[data-ticket="' + CSS.escape(id) + '"]')?.focus();
    }
  });

  for (const id of filterIds) {
    $(id).addEventListener(id === 'searchTickets' ? 'input' : 'change', () => {
      limit = PAGE_SIZE;
      render();
    });
  }
  $('loadMoreTickets').addEventListener('click', () => {
    limit += PAGE_SIZE;
    render();
  });
  $('toggleTicketFilters').addEventListener('click', () => {
    const show = $('ticketFilters').hidden;
    $('ticketFilters').hidden = !show;
    $('toggleTicketFilters').setAttribute('aria-expanded', String(show));
  });
  $('refreshTickets').addEventListener('click', load);
  load();
})();
