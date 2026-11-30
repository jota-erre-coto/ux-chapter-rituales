// Orquestador de hitos (hitos.js): lanza cada hito a su hora y una sola vez por semana.
// La hora local y las propiedades del script se sustituyen por dobles.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { cargarEn } = require('./cargar');

const HITOS = {
  convocatoria: { dia: 1, hora: '11:00' },
  propuesta: { dia: 1, hora: '13:00' },
  confirmacion: { dia: 2, hora: '11:00' },
  plazoSustitucion: { dia: 2, hora: '11:45' },
  anuncio: { dia: 2, hora: '12:00' },
  avisoSinNotas: { dia: 3, hora: '18:00' },
};
const RITUAL = { zonaHoraria: 'Europe/Madrid', espacio: 'spaces/x', disparadorActivo: true, hitos: HITOS };
// Lunes 2026-11-23, sesión el miércoles 25.
const SESION = '2026-11-25';

function montar({ sesiones = [SESION], rituales = { dr: RITUAL } } = {}) {
  const ctx = vm.createContext({ console: { log() {}, error: (m) => estado.errores.push(m) } });
  const s = cargarEn(ctx, 'planificador.js', 'hitos.js');
  const estado = { ahora: '2026-11-23T10:00', props: {}, lanzados: [], cancelaciones: [], errores: [], sesiones };
  const registrar = (nombre) => (ritual, contexto) => estado.lanzados.push({ hito: nombre, sesion: contexto.sesion, lunes: contexto.lunes });
  Object.assign(ctx, {
    RITUALES: rituales,
    Utilities: { formatDate: () => estado.ahora },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in estado.props ? estado.props[k] : null),
        setProperty: (k, v) => { estado.props[k] = v; },
      }),
    },
    sesionesDeLaSemana_: () => estado.sesiones.slice(),
    revisarCancelacion_: (r, datos) => estado.cancelaciones.push(datos),
    publicarEnEspacio_: (espacio, m) => estado.lanzados.push({ publicado: m.tipo }),
    mensajeConvocatoria: () => ({ tipo: 'convocatoria' }),
    mensajeSinSesion: () => ({ tipo: 'sinSesion' }),
    lanzarPropuesta_: registrar('propuesta'),
    lanzarConfirmaciones_: registrar('confirmacion'),
    revisarPlazo_: registrar('plazoSustitucion'),
    anunciar_: registrar('anuncio'),
  });
  const ejecutar = (ahora) => { estado.ahora = ahora; s('ejecutarHitos')(); };
  const nombres = () => estado.lanzados.map((l) => l.hito || l.publicado);
  return { s, ctx, estado, ejecutar, nombres };
}

test('un hito no se lanza antes de su hora y sí a partir de ella', () => {
  const m = montar();
  m.ejecutar('2026-11-23T10:59');
  assert.equal(m.nombres().length, 0);
  m.ejecutar('2026-11-23T11:00');
  assert.equal(m.nombres().join(','), 'convocatoria');
});

test('el mismo hito no se lanza dos veces en la misma semana, aunque el disparador siga ejecutándose', () => {
  const m = montar();
  m.ejecutar('2026-11-23T11:05');
  m.ejecutar('2026-11-23T11:10');
  m.ejecutar('2026-11-23T12:00');
  assert.equal(m.nombres().join(','), 'convocatoria');
  assert.equal(m.estado.props['hitos:dr:2026-11-23'], '["convocatoria"]');
});

test('cada hito se lanza a su hora y los anteriores no se repiten', () => {
  const m = montar();
  m.ejecutar('2026-11-23T11:00');
  m.ejecutar('2026-11-23T13:00');
  m.ejecutar('2026-11-24T11:00');
  m.ejecutar('2026-11-24T11:45');
  m.ejecutar('2026-11-24T12:00');
  assert.equal(m.nombres().join(','), 'convocatoria,propuesta,confirmacion,plazoSustitucion,anuncio');
});

test('al lanzar un hito, el manejador recibe la sesión y el lunes de la semana', () => {
  const m = montar();
  m.ejecutar('2026-11-23T13:00');
  const propuesta = m.estado.lanzados.find((l) => l.hito === 'propuesta');
  assert.equal(propuesta.sesion, SESION);
  assert.equal(propuesta.lunes, '2026-11-23');
});

test('un hito que se quedó sin ejecutar más de tres horas ya no se lanza', () => {
  const m = montar();
  m.ejecutar('2026-11-23T14:30');
  assert.equal(m.nombres().join(','), 'propuesta');
  const tarde = montar();
  tarde.ejecutar('2026-11-23T16:00');
  assert.equal(tarde.nombres().length, 0);
});

test('la semana siguiente vuelve a lanzar los hitos aunque la anterior ya los lanzara', () => {
  const m = montar();
  m.ejecutar('2026-11-23T11:00');
  m.estado.sesiones = ['2026-12-02'];
  m.ejecutar('2026-11-30T11:00');
  assert.equal(m.nombres().join(','), 'convocatoria,convocatoria');
  assert.equal(m.estado.props['hitos:dr:2026-11-30'], '["convocatoria"]');
});

test('una semana sin sesión lanza el aviso de semana sin sesión en lugar de la convocatoria, y solo una vez', () => {
  const m = montar({ sesiones: [] });
  m.ejecutar('2026-11-23T11:00');
  m.ejecutar('2026-11-23T11:05');
  m.ejecutar('2026-11-23T13:00');
  assert.equal(m.nombres().join(','), 'sinSesion');
  assert.ok(!m.nombres().includes('convocatoria'));
  assert.equal(m.estado.props['hitos:dr:2026-11-23'], '["sinSesion"]');
});

test('los hitos sin manejador no se lanzan ni se anotan como ejecutados', () => {
  const m = montar();
  m.ejecutar('2026-11-25T18:00');
  assert.equal(m.nombres().length, 0);
  assert.equal(m.estado.props['hitos:dr:2026-11-23'], undefined);
});

test('si un hito falla no se anota como ejecutado y se reintenta en la siguiente ejecución', () => {
  const m = montar();
  let falla = true;
  const original = m.ctx.lanzarPropuesta_;
  m.ctx.lanzarPropuesta_ = (r, c) => { if (falla) throw new Error('sin permiso'); original(r, c); };
  m.ejecutar('2026-11-23T13:00');
  assert.ok(!m.nombres().includes('propuesta'));
  assert.ok(m.estado.errores.some((e) => /Error en los hitos de dr/.test(e)));
  assert.ok(!(m.estado.props['hitos:dr:2026-11-23'] || '').includes('propuesta'));
  falla = false;
  m.ejecutar('2026-11-23T13:05');
  assert.ok(m.nombres().includes('propuesta'));
});

test('los hitos ya ejecutados antes de un fallo quedan anotados', () => {
  const m = montar();
  m.ctx.lanzarPropuesta_ = () => { throw new Error('fallo'); };
  m.ejecutar('2026-11-23T13:00');
  assert.equal(m.estado.props['hitos:dr:2026-11-23'], '["convocatoria"]');
  assert.equal(m.nombres().join(','), 'convocatoria');
});

test('si falla la revisión de cancelación, los hitos se lanzan igual', () => {
  const m = montar();
  m.ctx.revisarCancelacion_ = () => { throw new Error('calendario caído'); };
  m.ejecutar('2026-11-23T11:00');
  assert.equal(m.nombres().join(','), 'convocatoria');
  assert.ok(m.estado.errores.some((e) => /revisar la cancelación de dr/.test(e)));
});

test('la revisión de cancelación recibe el lunes, las sesiones y el día de hoy', () => {
  const m = montar();
  m.ejecutar('2026-11-24T09:00');
  assert.equal(m.estado.cancelaciones.length, 1);
  const c = m.estado.cancelaciones[0];
  assert.equal(c.lunes, '2026-11-23');
  assert.equal(c.hoy, '2026-11-24');
  assert.equal(c.sesiones.join(','), SESION);
});

test('solo se ejecutan los rituales con el disparador activo, y un ritual que falla no bloquea a los demás', () => {
  const rituales = {
    roto: { ...RITUAL },
    apagado: { ...RITUAL, disparadorActivo: false },
    dr: { ...RITUAL },
  };
  const m = montar({ rituales });
  let primero = true;
  m.ctx.sesionesDeLaSemana_ = () => { if (primero) { primero = false; throw new Error('calendario'); } return [SESION]; };
  m.ejecutar('2026-11-23T11:00');
  assert.equal(m.nombres().join(','), 'convocatoria');
  assert.equal(m.estado.props['hitos:dr:2026-11-23'], '["convocatoria"]');
  assert.equal(m.estado.props['hitos:apagado:2026-11-23'], undefined);
});

// ---- lanzarHito_ (a mano) ----

test('lanzar a mano un hito sin sesión esa semana falla, salvo la convocatoria', () => {
  const m = montar({ sesiones: [] });
  m.estado.ahora = '2026-11-24T09:00';
  assert.throws(() => m.s('lanzarHito_')(RITUAL, 'propuesta'), /no hay sesión/);
  assert.equal(m.nombres().length, 0);
});

test('lanzar a mano la convocatoria sin sesión esa semana lanza el aviso de semana sin sesión', () => {
  const m = montar({ sesiones: [] });
  m.estado.ahora = '2026-11-24T09:00';
  assert.equal(m.s('lanzarHito_')(RITUAL, 'convocatoria'), 'sinSesion');
  assert.equal(m.nombres().join(','), 'sinSesion');
});

test('lanzar a mano con sesión usa el hito pedido y la primera sesión de la semana', () => {
  const m = montar({ sesiones: ['2026-11-26', SESION] });
  m.estado.ahora = '2026-11-24T09:00';
  assert.equal(m.s('lanzarHito_')(RITUAL, 'anuncio'), 'anuncio');
  assert.equal(m.estado.lanzados[0].sesion, SESION);
});

test('lanzar un hito a mano no lo anota como ejecutado: el disparador lo lanza cuando toque', () => {
  const m = montar();
  m.estado.ahora = '2026-11-23T11:00';
  m.s('lanzarHito_')(RITUAL, 'convocatoria');
  assert.equal(m.estado.props['hitos:dr:2026-11-23'], undefined);
  m.ejecutar('2026-11-23T11:00');
  assert.equal(m.nombres().join(','), 'convocatoria,convocatoria');
});

test('los hitos que se pueden lanzar a mano son los que tienen manejador', () => {
  const m = montar();
  assert.equal(m.s('hitosManuales_')().sort().join(','), 'anuncio,confirmacion,convocatoria,plazoSustitucion,propuesta,sinSesion');
});
