// Reglas de permisos y validación del servicio del registro (servicio.js): hito, descartar,
// crear, editar, nombres y la entrada ejecutarOperacion_, con dobles del registro y de Chat.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { cargarEn } = require('./cargar');

const ORG = 'org@x.com';
const SUP = 'sup@x.com';
const RITUAL = { organizador: ORG, suplente: SUP, zonaHoraria: 'Europe/Madrid', espacio: 'spaces/x', disparoManual: true };

const tema = (cambios) => Object.assign(
  { id: 'DR-1', titulo: 'Un tema', estado: 'propuesto', tipo: 'Informar', duracion: 15, urgencia: 3,
    preparacion: 'Lista', fechaAlta: '2026-11-16', preferencia: false, asignado: false,
    responsable: 'ana@x.com', proponente: 'ana@x.com' },
  cambios
);
const valores = (cambios) => Object.assign(
  { titulo: 'Mi tema', tipo: 'Informar', duracion: '15', urgencia: '3', preparacion: 'Lista' },
  cambios
);

function montar({ temas = [tema()], ausente = false, miembros = [], enviarPrivadoOk = true } = {}) {
  const ctx = vm.createContext({ console: { error() {}, log() {} } });
  const s = cargarEn(ctx, 'dominio.js', 'ciclo-vida.js', 'servicio.js');
  const estado = { temas: temas.map((t) => ({ ...t })), hitos: [], guardados: [], privados: [], ausenteOpciones: null };
  Object.assign(ctx, {
    RITUALES: { dr: RITUAL },
    Utilities: { formatDate: () => '2026-11-24' },
    buscarTema_: (r, id) => { const t = estado.temas.find((x) => x.id === id); return t ? { ...t } : null; },
    actualizarTema_: (r, t) => { estado.temas = estado.temas.map((x) => (x.id === t.id ? { ...t } : x)); },
    organizadorAusente_: (r, opciones) => { estado.ausenteOpciones = opciones; return ausente; },
    miembrosDelEspacio_: () => miembros,
    guardarTemaNuevo_: (r, t) => { const nuevo = { ...t, id: 'DR-9' }; estado.guardados.push(nuevo); return nuevo; },
    enviarPrivado_: (id, m) => { estado.privados.push({ id, m }); return enviarPrivadoOk ? { name: 'm' } : null; },
    textoAvisoAsignacion: (t, quien) => `${t.id} asignado por ${quien}`,
    claveDeRitual_: () => 'dr',
    lanzarHito_: (r, hito) => { estado.hitos.push(hito); return hito; },
    nombresDelEspacio_: () => ({ [ORG]: 'Olga' }),
  });
  return { s, ctx, estado, ops: s('OPERACIONES_SERVICIO_') };
}

const claves = (r) => Object.keys(r.errores || {}).sort().join(',');

// ---- hito ----

test('el organizador y el suplente pueden lanzar un hito si el ritual admite disparo manual', () => {
  const m = montar();
  assert.deepEqual({ ...m.ops.hito(RITUAL, { email: ORG }, { hito: 'convocatoria' }) }, { ok: true, hito: 'convocatoria' });
  assert.equal(m.ops.hito(RITUAL, { email: SUP }, { hito: 'propuesta' }).ok, true);
  assert.equal(m.estado.hitos.join(','), 'convocatoria,propuesta');
});

test('quien no es organizador ni suplente no puede lanzar hitos y no se lanza nada', () => {
  const m = montar();
  const r = m.ops.hito(RITUAL, { email: 'ana@x.com' }, { hito: 'convocatoria' });
  assert.equal(r.ok, false);
  assert.equal(claves(r), 'actor');
  assert.equal(m.estado.hitos.length, 0);
});

test('con disparoManual desactivado ni el organizador puede lanzar hitos', () => {
  const m = montar();
  const sinDisparo = { ...RITUAL, disparoManual: false };
  const r = m.ops.hito(sinDisparo, { email: ORG }, { hito: 'convocatoria' });
  assert.equal(r.ok, false);
  assert.equal(claves(r), 'actor');
  assert.equal(m.estado.hitos.length, 0);
});

test('si el hito falla, el servicio devuelve un error de hito y no filtra el mensaje interno', () => {
  const m = montar();
  m.ctx.lanzarHito_ = () => { throw new Error('secreto interno'); };
  const r = m.ops.hito(RITUAL, { email: ORG }, { hito: 'anuncio' });
  assert.equal(r.ok, false);
  assert.equal(claves(r), 'hito');
  assert.doesNotMatch(r.errores.hito, /secreto interno/);
  assert.match(r.errores.hito, /anuncio/);
});

// ---- descartar ----

test('el responsable descarta su tema y queda descartado en el registro', () => {
  const m = montar();
  const r = m.ops.descartar(RITUAL, { email: 'ana@x.com' }, { id: 'DR-1' });
  assert.equal(r.ok, true);
  assert.equal(m.estado.temas[0].estado, 'descartado');
});

test('el organizador y el suplente descartan un tema ajeno, incluso asignado', () => {
  const m = montar({ temas: [tema({ asignado: true })] });
  assert.equal(m.ops.descartar(RITUAL, { email: SUP }, { id: 'DR-1' }).ok, true);
  assert.equal(m.estado.temas[0].estado, 'descartado');
});

test('un tema asignado no lo descarta su responsable, y un desconocido tampoco descarta ninguno', () => {
  const m = montar({ temas: [tema({ asignado: true })] });
  const asignado = m.ops.descartar(RITUAL, { email: 'ana@x.com' }, { id: 'DR-1' });
  assert.equal(asignado.ok, false);
  assert.match(asignado.errores.actor, /asignado/);
  const ajeno = m.ops.descartar(RITUAL, { email: 'luis@x.com' }, { id: 'DR-1' });
  assert.equal(ajeno.ok, false);
  assert.equal(m.estado.temas[0].estado, 'propuesto');
});

test('un tema resuelto no se descarta y un id inexistente da error de id', () => {
  const m = montar({ temas: [tema({ estado: 'resuelto' })] });
  const resuelto = m.ops.descartar(RITUAL, { email: ORG }, { id: 'DR-1' });
  assert.equal(claves(resuelto), 'estado');
  assert.equal(m.estado.temas[0].estado, 'resuelto');
  assert.equal(claves(m.ops.descartar(RITUAL, { email: ORG }, { id: 'DR-404' })), 'id');
});

// ---- crear ----

test('crear devuelve todos los errores de validación a la vez y no guarda nada', () => {
  const m = montar();
  const r = m.ops.crear(RITUAL, { email: 'ana@x.com' }, { valores: { titulo: '  ', tipo: 'Otro', duracion: '20', urgencia: '9', preparacion: 'No', enlace: 'ftp://x' } });
  assert.equal(r.ok, false);
  assert.equal(claves(r), 'duracion,enlace,preparacion,tipo,titulo,urgencia');
  assert.equal(m.estado.guardados.length, 0);
});

test('crear un tema propio lo guarda con la fecha de alta de hoy y sin leer la ausencia del organizador', () => {
  const m = montar();
  const r = m.ops.crear(RITUAL, { email: 'Ana@X.com' }, { valores: valores() });
  assert.equal(r.ok, true);
  assert.equal(r.tema.id, 'DR-9');
  assert.equal(r.tema.responsable, 'ana@x.com');
  assert.equal(r.tema.fechaAlta, '2026-11-24');
  assert.equal(r.tema.estado, 'propuesto');
  assert.equal(m.estado.ausenteOpciones, null);
  assert.equal(m.estado.privados.length, 0);
});

test('el organizador asigna un tema a un miembro y a este se le avisa en privado', () => {
  const m = montar({ miembros: [{ email: 'ana@x.com', id: 'users/7' }] });
  const r = m.ops.crear(RITUAL, { email: ORG, nombre: 'Olga' }, { valores: valores({ responsable: 'ana@x.com' }) });
  assert.equal(r.ok, true);
  assert.equal(r.tema.asignado, true);
  assert.equal(r.avisado, true);
  assert.equal(m.estado.privados[0].id, 'users/7');
  assert.match(m.estado.privados[0].m.text, /asignado por Olga/);
});

test('si el aviso de asignación falla, el tema se crea igualmente y queda marcado como no avisado', () => {
  const m = montar({ miembros: [{ email: 'ana@x.com', id: 'users/7' }], enviarPrivadoOk: false });
  const r = m.ops.crear(RITUAL, { email: ORG }, { valores: valores({ responsable: 'ana@x.com' }) });
  assert.equal(r.ok, true);
  assert.equal(r.avisado, false);
  assert.equal(m.estado.guardados.length, 1);
});

test('asignar un tema a alguien que no es miembro del espacio se rechaza', () => {
  const m = montar({ miembros: [{ email: 'ana@x.com', id: 'users/7' }] });
  const r = m.ops.crear(RITUAL, { email: ORG }, { valores: valores({ responsable: 'intruso@x.com' }) });
  assert.equal(claves(r), 'responsable');
  assert.equal(m.estado.guardados.length, 0);
});

test('un miembro cualquiera no puede asignar temas a otra persona', () => {
  const m = montar({ miembros: [{ email: 'luis@x.com', id: 'users/8' }] });
  const r = m.ops.crear(RITUAL, { email: 'ana@x.com' }, { valores: valores({ responsable: 'luis@x.com' }) });
  assert.equal(claves(r), 'responsable');
  assert.equal(m.estado.guardados.length, 0);
});

test('el suplente solo asigna si el organizador está ausente, y la ausencia se lee directa del calendario', () => {
  const miembros = [{ email: 'ana@x.com', id: 'users/7' }];
  const presente = montar({ miembros, ausente: false });
  const sinPermiso = presente.ops.crear(RITUAL, { email: SUP }, { valores: valores({ responsable: 'ana@x.com' }) });
  assert.equal(claves(sinPermiso), 'responsable');
  assert.equal(presente.estado.ausenteOpciones.directo, true);

  const ausente = montar({ miembros, ausente: true });
  const conPermiso = ausente.ops.crear(RITUAL, { email: SUP }, { valores: valores({ responsable: 'ana@x.com' }) });
  assert.equal(conPermiso.ok, true);
  assert.equal(conPermiso.tema.asignado, true);
});

// ---- editar ----

test('el responsable edita su tema del backlog y los cambios llegan al registro', () => {
  const m = montar();
  const r = m.ops.editar(RITUAL, { email: 'ana@x.com' }, { id: 'DR-1', valores: valores({ titulo: 'Nuevo título', urgencia: '5' }) });
  assert.equal(r.ok, true);
  assert.equal(m.estado.temas[0].titulo, 'Nuevo título');
  assert.equal(m.estado.temas[0].urgencia, 5);
});

test('editar con datos inválidos devuelve los errores y no escribe en el registro', () => {
  const m = montar();
  const r = m.ops.editar(RITUAL, { email: 'ana@x.com' }, { id: 'DR-1', valores: valores({ titulo: '', duracion: '99' }) });
  assert.equal(claves(r), 'duracion,titulo');
  assert.equal(m.estado.temas[0].titulo, 'Un tema');
});

test('solo el responsable edita su tema, y solo mientras está en el backlog', () => {
  const m = montar();
  assert.equal(claves(m.ops.editar(RITUAL, { email: ORG }, { id: 'DR-1', valores: valores({ titulo: 'Colado' }) })), 'actor');
  assert.equal(m.estado.temas[0].titulo, 'Un tema');
  const sel = montar({ temas: [tema({ estado: 'seleccionado' })] });
  assert.equal(claves(sel.ops.editar(RITUAL, { email: 'ana@x.com' }, { id: 'DR-1', valores: valores({ titulo: 'Tarde' }) })), 'estado');
  assert.equal(claves(m.ops.editar(RITUAL, { email: 'ana@x.com' }, { id: 'DR-404', valores: valores() })), 'id');
});

// ---- nombres y entrada ----

test('nombres devuelve los nombres de los miembros del espacio', () => {
  const m = montar();
  const r = m.ops.nombres(RITUAL, { email: 'ana@x.com' }, {});
  assert.equal(r.ok, true);
  assert.equal(r.nombres[ORG], 'Olga');
});

test('ejecutarOperacion_ rechaza sin identidad, con ritual inexistente o con acción inexistente, sin ejecutar nada', () => {
  const m = montar();
  const op = m.s('ejecutarOperacion_');
  assert.equal(claves(op('', { ritual: 'dr', accion: 'hito', hito: 'convocatoria' })), 'actor');
  assert.equal(claves(op(ORG, { ritual: 'zz', accion: 'hito' })), 'ritual');
  assert.equal(claves(op(ORG, { ritual: 'dr', accion: 'borrarTodo' })), 'accion');
  assert.equal(m.estado.hitos.length, 0);
});

test('ejecutarOperacion_ pasa a la operación el email de la sesión y no uno enviado en la petición', () => {
  const m = montar();
  const op = m.s('ejecutarOperacion_');
  const r = op('ana@x.com', { ritual: 'dr', accion: 'hito', hito: 'convocatoria', email: ORG, nombre: 'Olga' });
  assert.equal(r.ok, false);
  assert.equal(m.estado.hitos.length, 0);
});
