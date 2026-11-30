// /mis-temas desde chat.js: el selector de vista y la vuelta desde descartar conservan
// la vista, con dobles del registro y del espacio.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { cargarEn } = require('./cargar');

const RITUAL = { organizador: 'org@x.com', suplente: 'sup@x.com', zonaHoraria: 'Europe/Madrid' };
const TEMAS = [
  { id: 'DR-001', titulo: 'Mío', estado: 'propuesto', tipo: 'Informar', duracion: 15, urgencia: 3,
    preparacion: 'Lista', fechaAlta: '2026-11-16', responsable: 'org@x.com', proponente: 'org@x.com' },
  { id: 'DR-002', titulo: 'De otra', estado: 'propuesto', tipo: 'Informar', duracion: 15, urgencia: 3,
    preparacion: 'Lista', fechaAlta: '2026-11-16', responsable: 'ana@x.com', proponente: 'ana@x.com' },
];

function montar() {
  const ctx = vm.createContext({ console });
  const s = cargarEn(ctx, 'dominio.js', 'prioridad.js', 'ciclo-vida.js', 'mensajes.js', 'chat.js');
  Object.assign(ctx, {
    Utilities: { formatDate: () => '2026-11-24' },
    ritualDelEspacio_: () => RITUAL,
    leerTemas_: () => TEMAS.map((t) => ({ ...t })),
    buscarTema_: (r, id) => TEMAS.find((t) => t.id === id),
    nombresDelEspacio_: () => ({ 'ana@x.com': 'Ana' }),
  });
  return s;
}

const evento = (parametros) => ({
  chat: { user: { email: 'org@x.com' }, buttonClickedPayload: { space: { name: 'spaces/x' } } },
  commonEventObject: { parameters: parametros },
});
const tarjeta = (respuesta) => JSON.stringify(respuesta);

test('el selector cambia a «Resto del Chapter» y descartar vuelve a esa misma vista', () => {
  const s = montar();
  const otros = tarjeta(s('cambiarVistaMisTemas')(evento({ vista: 'otros' })));
  assert.match(otros, /"title":"Resto del Chapter"/);
  assert.match(otros, /De otra/);
  assert.doesNotMatch(otros, /<b>Mío<\/b>/);
  const confirmar = tarjeta(s('pedirDescarte')(evento({ id: 'DR-002', vista: 'otros' })));
  assert.match(confirmar, /"function":"volverAMisTemas","parameters":\[\{"key":"vista","value":"otros"\}\]/);
  const vuelta = tarjeta(s('volverAMisTemas')(evento({ vista: 'otros' })));
  assert.match(vuelta, /"title":"Resto del Chapter"/);
});

test('sin vista abre «Mis temas»', () => {
  const s = montar();
  const mios = tarjeta(s('volverAMisTemas')(evento({})));
  assert.match(mios, /"title":"Mis temas"/);
  assert.match(mios, /<b>Mío<\/b>/);
});
