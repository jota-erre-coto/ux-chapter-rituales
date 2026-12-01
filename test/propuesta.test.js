// Propuesta del lunes (propuesta.js): envío al organizador o al suplente, y los botones de
// la tarjeta, con dobles en memoria del registro, de las propiedades del script y de Chat.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { cargarEn } = require('./cargar');

const ORG = 'org@x.com';
const SUP = 'sup@x.com';
const RITUAL = { organizador: ORG, suplente: SUP, duracionSesionMin: 45, zonaHoraria: 'Europe/Madrid' };
const LUNES = '2026-11-23';

const tema = (id, cambios) => Object.assign(
  { id, titulo: `Tema ${id}`, estado: 'propuesto', preparacion: 'Lista', urgencia: 3, duracion: 15,
    fechaAlta: '2026-11-16', preferencia: false, responsable: `${id.toLowerCase()}@x.com` },
  cambios
);

function montar({ temas, propuesta, ausente = false, envioFalla = false }) {
  const ctx = vm.createContext({ console });
  const s = cargarEn(ctx, 'chat.js', 'ciclo-vida.js', 'dominio.js', 'planificador.js', 'prioridad.js', 'propuesta.js', 'servicio.js');
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const estado = {
    temas: temas.map((t) => ({ ...t })), props: {}, enviados: [], repintados: [], ausenteOpciones: null,
  };
  if (propuesta) estado.props[`propuesta:dr:${LUNES}`] = JSON.stringify(propuesta);
  Object.assign(ctx, {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in estado.props ? estado.props[k] : null),
        setProperty: (k, v) => { estado.props[k] = v; },
      }),
    },
    Utilities: { formatDate: (d, z, formato) => (formato === 'HH:mm' ? '13:00' : '2026-11-24') },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    RITUALES: { dr: RITUAL },
    claveDeRitual_: () => 'dr',
    leerTemas_: () => estado.temas.map(copia),
    buscarTema_: (r, id) => copia(estado.temas.find((t) => t.id === id)),
    actualizarTema_: (r, t) => { estado.temas = estado.temas.map((x) => (x.id === t.id ? { ...t } : x)); },
    nombresDelEspacio_: () => ({ [ORG]: 'Olga Organiza' }),
    conNombres: (t) => t,
    organizadorAusente_: (r, opciones) => { estado.ausenteOpciones = opciones; return ausente; },
    enviarPrivadoPorEmail_: (r, email, m) => {
      if (envioFalla) return null;
      estado.enviados.push({ email, m });
      return { name: `msg-${estado.enviados.length}` };
    },
    // La tarjeta se sustituye por un resumen de lo que recibe para pintar.
    mensajePropuesta: (r, p, seleccion, sustitutos, hoy, hora) => ({
      tipo: 'propuesta', ids: seleccion.map((t) => t.id), sustitutos: sustitutos.map((t) => t.id),
      estado: p.estado, confirmadaPor: p.confirmadaPor, enSustitucion: p.enSustitucion,
      organizadorNombre: p.organizadorNombre, hoy, hora,
    }),
    dialogoCambiarTema: (seleccion, fuera, parametros, errores) => ({ dialogo: 'cambiar', seleccion: seleccion.map((t) => t.id), fuera: fuera.map((t) => t.id), errores }),
    dialogoSoloUno: (seleccion) => ({ dialogo: 'soloUno', seleccion: seleccion.map((t) => t.id) }),
    dialogoAviso: (texto) => ({ dialogo: 'aviso', texto }),
    actualizarMensaje_: (nombre, m) => estado.repintados.push({ nombre, m }),
  });
  const ops = s('OPERACIONES_SERVICIO_');
  ctx.llamarServicio_ = (accion, r, datos) => ops[accion](r, { email: ctx.__actor }, datos);
  const propuestaGuardada = () => {
    const g = estado.props[`propuesta:dr:${LUNES}`];
    return g ? JSON.parse(g) : null;
  };
  return { s, ctx, estado, propuestaGuardada };
}

const pendiente = (ids, extra) => Object.assign(
  { claveRitual: 'dr', lunes: LUNES, sesion: '2026-11-25', ids, estado: 'pendiente', mensaje: 'spaces/x/messages/1' },
  extra
);
const campo = (valor) => ({ stringInputs: { value: valor === '' ? [] : [valor] } });
const evento = (actor, formulario) => ({
  chat: { user: { email: actor, name: 'users/1', displayName: 'Persona' }, buttonClickedPayload: { space: { spaceType: 'SPACE' } } },
  commonEventObject: {
    parameters: { ritual: 'dr', lunes: LUNES },
    formInputs: Object.fromEntries(Object.entries(formulario || {}).map(([k, v]) => [k, campo(v)])),
  },
});
const textoDe = (r) => r.hostAppDataAction.chatDataAction.createMessageAction.message.text;

// Cuatro temas de 15 min: en 45 min caben tres. El de urgencia 1 queda fuera.
const CUATRO = () => [
  tema('T1', { urgencia: 5 }), tema('T2', { urgencia: 4 }), tema('T3', { urgencia: 3 }), tema('T4', { urgencia: 1 }),
];

// ---- lanzarPropuesta_ ----

test('lanzar la propuesta la envía al organizador, con la selección por prioridad, y la guarda pendiente', () => {
  const m = montar({ temas: CUATRO() });
  m.s('lanzarPropuesta_')(RITUAL, { sesion: '2026-11-25', lunes: LUNES });
  assert.equal(m.estado.enviados.length, 1);
  assert.equal(m.estado.enviados[0].email, ORG);
  assert.equal(m.estado.enviados[0].m.enSustitucion, false);
  assert.equal(JSON.stringify(m.estado.enviados[0].m.ids), JSON.stringify(['T1', 'T2', 'T3']));
  const guardada = m.propuestaGuardada();
  assert.equal(JSON.stringify(guardada.ids), JSON.stringify(['T1', 'T2', 'T3']));
  assert.equal(guardada.estado, 'pendiente');
  assert.equal(guardada.enSustitucion, false);
  assert.equal(guardada.mensaje, 'msg-1');
  assert.equal(guardada.sesion, '2026-11-25');
});

test('con el organizador ausente la propuesta va al suplente, marcada en sustitución y con el nombre del organizador', () => {
  const m = montar({ temas: CUATRO(), ausente: true });
  m.s('lanzarPropuesta_')(RITUAL, { sesion: '2026-11-25', lunes: LUNES });
  assert.equal(m.estado.enviados[0].email, SUP);
  const guardada = m.propuestaGuardada();
  assert.equal(guardada.enSustitucion, true);
  assert.equal(guardada.organizadorNombre, 'Olga Organiza');
  assert.equal(m.estado.enviados[0].m.enSustitucion, true);
  assert.equal(m.estado.enviados[0].m.organizadorNombre, 'Olga Organiza');
});

test('la propuesta no se fía de la caché para saber si el organizador está ausente', () => {
  const m = montar({ temas: CUATRO() });
  m.s('lanzarPropuesta_')(RITUAL, { sesion: '2026-11-25', lunes: LUNES });
  assert.equal(m.estado.ausenteOpciones.sinCache, true);
});

test('si no se puede enviar la propuesta, falla y no queda guardada', () => {
  const m = montar({ temas: CUATRO(), envioFalla: true });
  assert.throws(() => m.s('lanzarPropuesta_')(RITUAL, { sesion: '2026-11-25', lunes: LUNES }), /No se ha podido enviar la propuesta a org@x.com/);
  assert.equal(m.propuestaGuardada(), null);
});

// ---- repintarPropuesta_ ----

test('repintar la propuesta conserva su estado y quién la confirmó, y deja fuera los temas que ya no existen', () => {
  const m = montar({ temas: CUATRO() });
  const confirmada = pendiente(['T1', 'T9'], { estado: 'confirmada', confirmadaPor: 'Persona', enSustitucion: true, organizadorNombre: 'Olga Organiza' });
  const tarjeta = m.s('repintarPropuesta_')(RITUAL, confirmada);
  assert.equal(tarjeta.estado, 'confirmada');
  assert.equal(tarjeta.confirmadaPor, 'Persona');
  assert.equal(tarjeta.enSustitucion, true);
  assert.equal(JSON.stringify(tarjeta.ids), JSON.stringify(['T1']));
  assert.equal(JSON.stringify(tarjeta.sustitutos), JSON.stringify(['T2', 'T3', 'T4']));
  assert.equal(confirmada.estado, 'confirmada');
});

// ---- Confirmar ----

test('confirmar deja los temas seleccionados en el registro y la propuesta confirmada, a nombre de quien la pulsa', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2']) });
  m.ctx.__actor = ORG;
  const r = m.s('confirmarPropuesta')(evento(ORG));
  assert.equal(JSON.stringify(m.estado.temas.map((t) => t.estado)), JSON.stringify(['seleccionado', 'seleccionado', 'propuesto', 'propuesto']));
  const guardada = m.propuestaGuardada();
  assert.equal(guardada.estado, 'confirmada');
  assert.equal(guardada.confirmadaPor, 'Persona');
  const pintada = r.hostAppDataAction.chatDataAction.updateMessageAction.message;
  assert.equal(pintada.estado, 'confirmada');
});

test('el suplente también puede confirmar la propuesta', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1']) });
  m.ctx.__actor = SUP;
  m.s('confirmarPropuesta')(evento(SUP));
  assert.equal(m.propuestaGuardada().estado, 'confirmada');
  assert.equal(m.estado.temas[0].estado, 'seleccionado');
});

test('quien no es organizador ni suplente no puede confirmar, y no cambia nada', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1']) });
  m.ctx.__actor = 't1@x.com';
  const r = m.s('confirmarPropuesta')(evento('t1@x.com'));
  assert.match(textoDe(r), /Solo el organizador o el suplente/);
  assert.equal(m.propuestaGuardada().estado, 'pendiente');
  assert.equal(m.estado.temas[0].estado, 'propuesto');
});

test('una propuesta ya confirmada no se puede confirmar otra vez', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1'], { estado: 'confirmada' }) });
  m.ctx.__actor = ORG;
  const r = m.s('confirmarPropuesta')(evento(ORG));
  assert.match(textoDe(r), /ya está confirmada/);
});

test('si falta una propuesta guardada el botón avisa en vez de confirmar', () => {
  const m = montar({ temas: CUATRO() });
  m.ctx.__actor = ORG;
  assert.match(textoDe(m.s('confirmarPropuesta')(evento(ORG))), /No se encuentra esta propuesta/);
});

test('si un tema ya no se puede seleccionar, la propuesta sigue pendiente y no se toca ningún tema', () => {
  const temas = CUATRO();
  temas[1].preparacion = 'Falta preparación';
  const m = montar({ temas, propuesta: pendiente(['T1', 'T2']) });
  m.ctx.__actor = ORG;
  const r = m.s('confirmarPropuesta')(evento(ORG));
  assert.match(textoDe(r), /No se ha podido confirmar/);
  assert.equal(m.propuestaGuardada().estado, 'pendiente');
  assert.equal(m.estado.temas[0].estado, 'propuesto');
});

// ---- Cambiar tema ----

test('«Cambiar tema» sustituye un tema por otro y repinta la tarjeta original sin tocar el registro', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2']) });
  m.s('aplicarCambioTema')(evento(ORG, { sale: 'T2', entra: 'T4' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T4']));
  assert.equal(m.propuestaGuardada().estado, 'pendiente');
  assert.equal(m.estado.repintados.length, 1);
  assert.equal(m.estado.repintados[0].nombre, 'spaces/x/messages/1');
  assert.equal(JSON.stringify(m.estado.repintados[0].m.ids), JSON.stringify(['T1', 'T4']));
  assert.ok(m.estado.temas.every((t) => t.estado === 'propuesto'));
});

test('«Cambiar tema» sin quitar ninguno añade el tema nuevo si cabe en la sesión', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2']) });
  m.s('aplicarCambioTema')(evento(ORG, { sale: '', entra: 'T3' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2', 'T3']));
});

test('«Cambiar tema» rechaza el cambio que pasa de la duración de la sesión y deja la propuesta como estaba', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2', 'T3']) });
  const r = m.s('aplicarCambioTema')(evento(ORG, { sale: '', entra: 'T4' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2', 'T3']));
  assert.equal(m.estado.repintados.length, 0);
  const dialogo = r.action.navigations[0].updateCard;
  assert.match(dialogo.errores.duracion, /60 minutos/);
});

test('«Cambiar tema» quitando uno sin elegir cuál entra no lo quita y pide elegir el tema que entra', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2']) });
  const r = m.s('aplicarCambioTema')(evento(ORG, { sale: 'T2', entra: '' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2']));
  assert.equal(r.action.navigations[0].updateCard.errores.entra, 'Elige el tema que entra.');
});

test('«Cambiar tema» no admite un tema que ya está en la propuesta ni uno al que le falta preparación', () => {
  const temas = CUATRO();
  temas[3].preparacion = 'Falta preparación';
  const m = montar({ temas, propuesta: pendiente(['T1', 'T2']) });
  const repetido = m.s('aplicarCambioTema')(evento(ORG, { sale: 'T2', entra: 'T1' }));
  assert.match(repetido.action.navigations[0].updateCard.errores.id, /ya está en la propuesta/);
  const sinPreparar = m.s('aplicarCambioTema')(evento(ORG, { sale: 'T2', entra: 'T4' }));
  assert.match(sinPreparar.action.navigations[0].updateCard.errores.id, /le falta preparación/);
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2']));
});

test('el suplente puede cambiar un tema; cualquier otra persona no, ni abriendo el diálogo', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2']) });
  m.s('aplicarCambioTema')(evento(SUP, { sale: 'T2', entra: 'T3' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T3']));

  const intruso = 't4@x.com';
  const r = m.s('aplicarCambioTema')(evento(intruso, { sale: 'T1', entra: 'T2' }));
  assert.match(textoDe(r), /Solo el organizador o el suplente/);
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T3']));
  const dialogo = m.s('abrirCambioTema')(evento(intruso));
  assert.equal(dialogo.action.navigations[0].pushCard.dialogo, 'aviso');
});

test('el diálogo de «Cambiar tema» ofrece los sustitutos y el resto del backlog, nunca los que ya están en la propuesta', () => {
  const temas = CUATRO();
  temas.push(tema('T5', { preparacion: 'La tendré para la sesión' }));
  const m = montar({ temas, propuesta: pendiente(['T1', 'T2']) });
  const d = m.s('abrirCambioTema')(evento(ORG)).action.navigations[0].pushCard;
  assert.equal(JSON.stringify(d.seleccion), JSON.stringify(['T1', 'T2']));
  assert.equal(JSON.stringify(d.fuera), JSON.stringify(['T3', 'T4', 'T5']));
});

test('una propuesta confirmada ya no admite cambios de tema', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2'], { estado: 'confirmada' }) });
  const r = m.s('aplicarCambioTema')(evento(ORG, { sale: 'T2', entra: 'T3' }));
  assert.match(textoDe(r), /ya está confirmada/);
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2']));
});

// ---- Dejar solo uno ----

test('«Dejar solo uno» deja únicamente el tema elegido y repinta la tarjeta', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2', 'T3']) });
  const r = m.s('aplicarSoloUno')(evento(ORG, { queda: 'T2' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T2']));
  assert.equal(m.propuestaGuardada().estado, 'pendiente');
  assert.equal(JSON.stringify(m.estado.repintados[0].m.ids), JSON.stringify(['T2']));
  assert.equal(textoDe(r), 'Propuesta actualizada.');
});

test('«Dejar solo uno» con un tema que no está en la propuesta no cambia nada', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2']) });
  const r = m.s('aplicarSoloUno')(evento(ORG, { queda: 'T4' }));
  assert.match(textoDe(r), /T4 no está en la propuesta/);
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2']));
  assert.equal(m.estado.repintados.length, 0);
});

test('«Dejar solo uno» lo pueden pulsar el organizador y el suplente, y nadie más, ni abriendo el diálogo', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1', 'T2', 'T3']) });
  const r = m.s('aplicarSoloUno')(evento('t2@x.com', { queda: 'T2' }));
  assert.match(textoDe(r), /Solo el organizador o el suplente/);
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T1', 'T2', 'T3']));
  assert.equal(m.s('abrirSoloUno')(evento('t2@x.com')).action.navigations[0].pushCard.dialogo, 'aviso');
  assert.equal(m.s('abrirSoloUno')(evento(SUP)).action.navigations[0].pushCard.dialogo, 'soloUno');
  m.s('aplicarSoloUno')(evento(SUP, { queda: 'T3' }));
  assert.equal(JSON.stringify(m.propuestaGuardada().ids), JSON.stringify(['T3']));
});

test('un ritual que no existe en el botón da aviso y no toca la propuesta', () => {
  const m = montar({ temas: CUATRO(), propuesta: pendiente(['T1']) });
  const e = evento(ORG, { queda: 'T1' });
  e.commonEventObject.parameters.ritual = 'otro';
  assert.match(textoDe(m.s('aplicarSoloUno')(e)), /Ese ritual no existe/);
});
