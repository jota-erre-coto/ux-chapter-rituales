// Adaptador de Calendar (calendario.js): sesiones de la semana y detección de fuera de la
// oficina, con dobles de CalendarApp, la caché y la sesión.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { cargarEn } = require('./cargar');

const ORG = 'org@x.com';
const RITUAL = { organizador: ORG, zonaHoraria: 'Europe/Madrid', eventoSerieId: 'serie123' };
const HOY = '2026-11-24';

const D = (local) => new Date(`${local}:00Z`);
const evento = ({ id, inicio, fin, tipo }) => ({
  getId: () => id, getStartTime: () => D(inicio), getEndTime: () => D(fin), getEventType: () => tipo,
});

function montar({ eventos = [], quien = ORG, cacheInicial = {}, calendario = true, respuestaServicio } = {}) {
  const ctx = vm.createContext({ console });
  const s = cargarEn(ctx, 'planificador.js', 'calendario.js');
  const estado = { cache: { ...cacheInicial }, puestos: [], consultas: [], servicio: [] };
  const iso = (d) => d.toISOString();
  Object.assign(ctx, {
    Utilities: {
      parseDate: (texto) => new Date(`${texto.replace(' ', 'T')}:00Z`),
      formatDate: (d, z, formato) => (formato === 'yyyy-MM-dd' ? iso(d).slice(0, 10) : iso(d).slice(0, 16)),
    },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [`${HOY}T09:00:00Z`])); } },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (k in estado.cache ? estado.cache[k] : null),
        put: (k, v, seg) => { estado.cache[k] = v; estado.puestos.push({ k, v, seg }); },
      }),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => quien.toUpperCase() }) },
    CalendarApp: {
      EventType: { OUT_OF_OFFICE: 'OOO', DEFAULT: 'DEFAULT' },
      getCalendarById: (id) => (calendario ? { getEvents: (ini, fin) => { estado.consultas.push({ id, ini, fin }); return eventos; } } : null),
    },
    llamarServicio_: (accion, r, datos) => { estado.servicio.push(accion); return respuestaServicio; },
  });
  return { s, estado };
}

const ooo = (inicio, fin) => evento({ id: 'o', inicio, fin, tipo: 'OOO' });

// ---- sesionesDeLaSemana_ ----

test('las sesiones de la semana son las ocurrencias de la serie del ritual, no las de otro evento con el mismo título', () => {
  const m = montar({ eventos: [
    evento({ id: 'serie123@google.com', inicio: '2026-11-25T10:00', fin: '2026-11-25T11:00' }),
    evento({ id: 'otraSerie@google.com', inicio: '2026-11-26T10:00', fin: '2026-11-26T11:00' }),
    evento({ id: 'serie123_20261127T100000Z', inicio: '2026-11-27T10:00', fin: '2026-11-27T11:00' }),
  ] });
  assert.equal(m.s('sesionesDeLaSemana_')(RITUAL, '2026-11-23').join(','), '2026-11-25');
});

test('las sesiones se buscan de lunes a domingo en el calendario del organizador', () => {
  const m = montar();
  m.s('sesionesDeLaSemana_')(RITUAL, '2026-11-23');
  const c = m.estado.consultas[0];
  assert.equal(c.id, ORG);
  assert.equal(c.ini.toISOString(), '2026-11-23T00:00:00.000Z');
  assert.equal(c.fin.toISOString(), '2026-11-30T00:00:00.000Z');
});

test('si no se puede leer el calendario del organizador se avisa con un error claro', () => {
  const m = montar({ calendario: false });
  assert.throws(() => m.s('sesionesDeLaSemana_')(RITUAL, '2026-11-23'), /No se puede leer el calendario de org@x.com/);
});

// ---- ausenciasDelDia_ ----

test('solo cuentan los eventos de fuera de la oficina, con su inicio y fin en hora local', () => {
  const m = montar({ eventos: [
    ooo('2026-11-24T00:00', '2026-11-25T00:00'),
    evento({ id: 'r', inicio: '2026-11-24T10:00', fin: '2026-11-24T11:00', tipo: 'DEFAULT' }),
  ] });
  const ausencias = m.s('ausenciasDelDia_')(RITUAL, HOY);
  assert.equal(ausencias.length, 1);
  assert.equal(ausencias[0].desde, '2026-11-24T00:00');
  assert.equal(ausencias[0].hasta, '2026-11-25T00:00');
});

// ---- organizadorAusente_ ----

test('el organizador está ausente si tiene un fuera de la oficina que toca hoy', () => {
  const m = montar({ eventos: [ooo('2026-11-24T09:00', '2026-11-24T13:00')] });
  assert.equal(m.s('organizadorAusente_')(RITUAL, { sinCache: true }), true);
});

test('una ausencia que termina justo a las 00:00 de hoy o empieza a las 00:00 de mañana no cuenta', () => {
  const ayer = montar({ eventos: [ooo('2026-11-23T09:00', '2026-11-24T00:00')] });
  assert.equal(ayer.s('organizadorAusente_')(RITUAL, { sinCache: true }), false);
  const manana = montar({ eventos: [ooo('2026-11-25T00:00', '2026-11-26T00:00')] });
  assert.equal(manana.s('organizadorAusente_')(RITUAL, { sinCache: true }), false);
});

test('sin eventos de fuera de la oficina no está ausente aunque tenga otras reuniones', () => {
  const m = montar({ eventos: [evento({ id: 'r', inicio: '2026-11-24T09:00', fin: '2026-11-24T18:00', tipo: 'DEFAULT' })] });
  assert.equal(m.s('organizadorAusente_')(RITUAL), false);
});

test('la respuesta se guarda en caché diez minutos y la siguiente consulta no va al calendario', () => {
  const m = montar({ eventos: [ooo('2026-11-24T09:00', '2026-11-24T13:00')] });
  assert.equal(m.s('organizadorAusente_')(RITUAL), true);
  assert.deepEqual({ ...m.estado.puestos[0] }, { k: `ausencia:${ORG}:${HOY}`, v: 'si', seg: 600 });
  assert.equal(m.s('organizadorAusente_')(RITUAL), true);
  assert.equal(m.estado.consultas.length, 1);
});

test('la caché distingue «no» de «sin dato»: un «no» guardado se respeta', () => {
  const m = montar({ eventos: [ooo('2026-11-24T09:00', '2026-11-24T13:00')], cacheInicial: { [`ausencia:${ORG}:${HOY}`]: 'no' } });
  assert.equal(m.s('organizadorAusente_')(RITUAL), false);
  assert.equal(m.estado.consultas.length, 0);
});

test('con sinCache se ignora la caché y se actualiza con la respuesta nueva', () => {
  const m = montar({ eventos: [ooo('2026-11-24T09:00', '2026-11-24T13:00')], cacheInicial: { [`ausencia:${ORG}:${HOY}`]: 'no' } });
  assert.equal(m.s('organizadorAusente_')(RITUAL, { sinCache: true }), true);
  assert.equal(m.estado.cache[`ausencia:${ORG}:${HOY}`], 'si');
});

test('quien no es el organizador pregunta al servicio, que es quien puede leer su calendario', () => {
  const m = montar({ quien: 'sup@x.com', respuestaServicio: { ok: true, ausente: true } });
  assert.equal(m.s('organizadorAusente_')(RITUAL, { sinCache: true }), true);
  assert.equal(m.estado.servicio.join(','), 'ausencia');
  assert.equal(m.estado.consultas.length, 0);
});

test('con la opción directo lee el calendario aunque no sea el organizador', () => {
  const m = montar({ quien: 'servicio@x.com', eventos: [ooo('2026-11-24T09:00', '2026-11-24T13:00')] });
  assert.equal(m.s('organizadorAusente_')(RITUAL, { directo: true, sinCache: true }), true);
  assert.equal(m.estado.servicio.length, 0);
});

test('si el servicio falla, el error se propaga y no se guarda nada en caché', () => {
  const m = montar({ quien: 'sup@x.com', respuestaServicio: { ok: false, errores: { servicio: 'No se ha podido acceder.' } } });
  assert.throws(() => m.s('organizadorAusente_')(RITUAL, { sinCache: true }), /No se ha podido acceder/);
  assert.equal(m.estado.puestos.length, 0);
});
