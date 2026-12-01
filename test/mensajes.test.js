const test = require('node:test');
const assert = require('node:assert/strict');
const { cargar } = require('./cargar');

const simbolo = cargar('dominio.js', 'prioridad.js', 'mensajes.js');
const campos = (tarjeta) =>
  tarjeta.sections[0].widgets
    .map((w) => (w.textInput || w.selectionInput || {}).name)
    .filter(Boolean);

test('el diálogo de alta pide los 3 obligatorios antes que los opcionales', () => {
  const tarjeta = simbolo('dialogoAltaTema')();
  assert.deepEqual([...campos(tarjeta)], [
    'titulo', 'tipo', 'duracion', 'urgencia', 'preparacion', 'contexto', 'enlace',
  ]);
});

test('al reabrir por un error, conserva lo escrito y muestra los errores', () => {
  const tarjeta = simbolo('dialogoAltaTema')(
    { titulo: 'Tag', duracion: '45', urgencia: '4' },
    { tipo: 'Elige el tipo de feedback.' }
  );
  const widgets = tarjeta.sections[0].widgets;
  assert.match(widgets[0].textParagraph.text, /Elige el tipo de feedback/);
  const titulo = widgets.find((w) => w.textInput && w.textInput.name === 'titulo');
  assert.equal(titulo.textInput.value, 'Tag');
  const duracion = widgets.find((w) => w.selectionInput && w.selectionInput.name === 'duracion');
  assert.equal(duracion.selectionInput.items.find((i) => i.selected).value, '45');
});

const conPrioridad = cargar('dominio.js', 'prioridad.js', 'mensajes.js');
// Texto de un mensaje en tarjeta: título, párrafos y temas, con <br> como salto de línea.
const contenido = (m) => [m.text || ''].concat(
  ...(m.cardsV2 || []).map((c) => c.card.sections.flatMap((s) => s.widgets).map((w) =>
    (w.textParagraph && w.textParagraph.text) || (w.decoratedText && [w.decoratedText.topLabel, w.decoratedText.text, w.decoratedText.bottomLabel].join(' ')) || ''))
).join('\n');
const tituloDe = (m) => m.cardsV2[0].card.sections[0].widgets[0].textParagraph.text.match(/^<b>(.*?)<\/b>/)[1];
const botonesDeTarjeta = (m) => [...m.cardsV2[0].card.sections[0].widgets.find((x) => x.buttonList).buttonList.buttons];
const botones = (seccion) =>
  [...(seccion.widgets.find((w) => w.buttonList) || { buttonList: { buttons: [] } }).buttonList.buttons]
    .map((b) => b.text);

test('/mis-temas solo pinta los botones que el ciclo de vida permite', () => {
  const tema = { id: 'DR-001', titulo: 'Tag', estado: 'propuesto', tipo: 'Informar', duracion: 15,
    urgencia: 3, preparacion: 'Lista', fechaAlta: '2026-11-03', responsable: 'atoca@civitatis.com' };
  const tarjeta = conPrioridad('dialogoMisTemas')(
    [tema, Object.assign({}, tema, { id: 'DR-002', estado: 'resuelto' })],
    [],
    '2026-11-03',
    (t) => ({ editar: t.estado === 'propuesto', descartar: t.estado === 'propuesto' })
  );
  assert.deepEqual(botones(tarjeta.sections[0]), ['Editar', 'Descartar']);
  assert.deepEqual(botones(tarjeta.sections[1]), []);
});

test('/mis-temas sin temas invita a usar /tema', () => {
  const tarjeta = conPrioridad('dialogoMisTemas')([], [], '2026-11-03', () => ({}));
  assert.match(tarjeta.sections[0].widgets[0].textParagraph.text, /\/tema/);
});

test('en edición el diálogo guarda los cambios del tema y no crea uno nuevo', () => {
  const tarjeta = conPrioridad('dialogoAltaTema')({ titulo: 'Tag' }, null, { id: 'DR-001' });
  const boton = tarjeta.sections[0].widgets.find((w) => w.buttonList).buttonList.buttons[0];
  assert.equal(tarjeta.header.title, 'Editar DR-001');
  assert.equal(boton.onClick.action.function, 'guardarEdicion');
  assert.equal(boton.onClick.action.parameters[0].value, 'DR-001');
});

test('el campo Responsable solo aparece para quien puede asignar, con su nombre marcado', () => {
  const dialogo = conPrioridad('dialogoAltaTema');
  assert.ok(![...campos(dialogo())].includes('responsable'));
  const asignables = [
    { email: 'atoca@civitatis.com', nombre: 'Alberto' },
    { email: 'jcoto@civitatis.com', nombre: 'Jota' },
  ];
  const tarjeta = dialogo(null, null, null, asignables, 'jcoto@civitatis.com');
  const campo = tarjeta.sections[0].widgets.find((w) => w.selectionInput && w.selectionInput.name === 'responsable');
  const elegido = campo.selectionInput.items.find((i) => i.selected);
  assert.equal(elegido.value, 'jcoto@civitatis.com');
  assert.equal(elegido.text, 'Jota (tú)');
});

const ritualPruebas = { nombre: 'Design Review', actaId: 'ACTA', hitos: { propuesta: { dia: 1, hora: '13:00' } } };

test('la convocatoria nombra la sesión, el cierre de las 13:00 y abre el diálogo de alta', () => {
  const mensaje = conPrioridad('mensajeConvocatoria')(ritualPruebas, '2026-11-25');
  assert.match(contenido(mensaje), /miércoles 25 de noviembre/);
  assert.match(contenido(mensaje), /13:00/);
  const boton = botonesDeTarjeta(mensaje)[0];
  assert.equal(boton.text, 'Proponer tema');
  assert.equal(boton.onClick.action.function, 'abrirAltaTema');
  assert.equal(boton.onClick.action.interaction, 'OPEN_DIALOG');
  const acta = botonesDeTarjeta(mensaje)[1];
  assert.equal(acta.onClick.openLink.url, 'https://docs.google.com/document/d/ACTA/edit');
});

test('una semana sin sesión lo dice en el título y deja proponer tema como acción secundaria', () => {
  const mensaje = conPrioridad('mensajeSinSesion')(ritualPruebas, '2026-11-23');
  assert.equal(tituloDe(mensaje), 'Esta semana no hay Design Review');
  const [proponer] = botonesDeTarjeta(mensaje);
  assert.equal(proponer.onClick.action.function, 'abrirAltaTema');
  assert.equal(proponer.type, 'OUTLINED');
});

const ritualPropuesta = {
  nombre: 'Design Review', duracionSesionMin: 60,
  hitos: { confirmacion: { dia: 2, hora: '11:00' } },
};
const temaPropuesto = (cambios) => Object.assign(
  { id: 'DR-001', titulo: 'Tag', tipo: 'Informar', duracion: 30, urgencia: 3, preparacion: 'Lista',
    fechaAlta: '2026-11-16', responsable: 'atoca@civitatis.com', preferencia: false },
  cambios
);
const botonesDe = (mensaje) => {
  const secciones = mensaje.cardsV2[0].card.sections;
  const lista = secciones[secciones.length - 1].widgets.find((w) => w.buttonList);
  return lista ? [...lista.buttonList.buttons].map((b) => b.text) : [];
};

test('la propuesta pendiente muestra los temas, los minutos, el plazo y los tres botones', () => {
  const mensaje = conPrioridad('mensajePropuesta')(
    ritualPropuesta,
    { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25', estado: 'pendiente' },
    [temaPropuesto({}), temaPropuesto({ id: 'DR-002', duracion: 15, preferencia: true })],
    [temaPropuesto({ id: 'DR-003' })],
    '2026-11-23'
  );
  assert.equal(tituloDe(mensaje), 'Propuesta de temas: Design Review, miércoles 25 de noviembre');
  const pie = JSON.stringify(mensaje.cardsV2);
  assert.match(pie, /Ocupan 45 de los 60 minutos/);
  assert.match(pie, /Sustitutos si alguien no confirma: «Tag» \(DR-003\)/);
  assert.match(pie, /Confírmala antes del martes a las 11:00/);
  assert.match(pie, /aplazado de la sesión anterior/);
  assert.deepEqual(botonesDe(mensaje), ['Confirmar', 'Cambiar tema', 'Dejar solo uno']);
});

test('la propuesta confirmada no tiene botones y una vacía solo deja añadir', () => {
  const mensajePropuesta = conPrioridad('mensajePropuesta');
  const base = { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25' };
  const confirmada = mensajePropuesta(ritualPropuesta, Object.assign({ estado: 'confirmada', confirmadaPor: 'Jota' }, base), [temaPropuesto({})], [], '2026-11-23');
  assert.match(tituloDe(confirmada), /^Propuesta confirmada: Design Review/);
  assert.deepEqual(botonesDe(confirmada), []);
  const vacia = mensajePropuesta(ritualPropuesta, Object.assign({ estado: 'pendiente' }, base), [], [], '2026-11-23');
  assert.deepEqual(botonesDe(vacia), ['Añadir tema']);
});

test('cada tema de /mis-temas muestra su fecha de alta', () => {
  const tema = { id: 'DR-001', titulo: 'Tag', estado: 'propuesto', tipo: 'Informar', duracion: 15,
    urgencia: 3, preparacion: 'Lista', fechaAlta: '2026-11-03', responsable: 'atoca@civitatis.com' };
  const tarjeta = conPrioridad('dialogoMisTemas')([tema], [], '2026-11-18', () => ({}));
  assert.equal(tarjeta.sections[0].widgets[0].decoratedText.topLabel, 'DR-001 · creado el 3 nov 2026');
  assert.match(tarjeta.sections[0].widgets[0].decoratedText.text, /^<b>Tag<\/b><br>.*Propuesto/);
});

test('si la propuesta llega al suplente, dice por qué', () => {
  const mensaje = conPrioridad('mensajePropuesta')(
    Object.assign({ organizador: 'jcoto@civitatis.com' }, ritualPropuesta),
    { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25', estado: 'pendiente', enSustitucion: true },
    [temaPropuesto({})], [], '2026-11-23'
  );
  assert.match(contenido(mensaje), /<\/b><br><br>Te llega a ti porque jcoto@civitatis.com está fuera de la oficina/);
});

test('la propuesta nombra a las personas por su nombre si lo conoce', () => {
  const nombres = { 'atoca@civitatis.com': 'Ana Toca', 'jcoto@civitatis.com': 'Jota Coto' };
  const temas = conPrioridad('conNombres')([temaPropuesto({}), temaPropuesto({ responsable: 'otra@civitatis.com' })], nombres);
  const mensaje = conPrioridad('mensajePropuesta')(
    Object.assign({ organizador: 'jcoto@civitatis.com' }, ritualPropuesta),
    { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25', estado: 'pendiente',
      enSustitucion: true, organizadorNombre: 'Jota Coto' },
    temas, [], '2026-11-23'
  );
  const pie = JSON.stringify(mensaje.cardsV2);
  assert.match(pie, /responsable: Ana Toca/);
  assert.match(pie, /responsable: otra@civitatis.com/);
  assert.match(contenido(mensaje), /porque Jota Coto está fuera de la oficina/);
});

test('la propuesta no menciona el plazo de confirmación si ya ha pasado', () => {
  const mensajePropuesta = conPrioridad('mensajePropuesta');
  const propuesta = { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25', estado: 'pendiente' };
  const elMartes = JSON.stringify(mensajePropuesta(ritualPropuesta, propuesta, [temaPropuesto({})], [], '2026-11-24').cardsV2);
  const elMiercoles = JSON.stringify(mensajePropuesta(ritualPropuesta, propuesta, [temaPropuesto({})], [], '2026-11-25').cardsV2);
  assert.match(elMartes, /Confírmala antes del martes a las 11:00/);
  assert.doesNotMatch(elMiercoles, /Confírmala/);
});

const conRonda = cargar('dominio.js', 'prioridad.js', 'confirmacion.js', 'mensajes.js');
const ritualRonda = { nombre: 'Design Review', hitos: { plazoSustitucion: { dia: 2, hora: '11:45' }, anuncio: { dia: 2, hora: '12:00' } } };
const propuestaRonda = { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25' };
const botonesTarjeta = (m) => {
  const w = m.cardsV2[0].card.sections[0].widgets.find((x) => x.buttonList);
  return [...w.buttonList.buttons];
};

test('la petición de confirmación abre diálogo solo si faltan contexto o enlace', () => {
  const peticion = conRonda('mensajePeticionConfirmacion');
  const sinInfo = peticion(ritualRonda, propuestaRonda, temaPropuesto({ contexto: '', enlace: '' }));
  assert.match(contenido(sinInfo), /<b>Confirma antes de las 11:45 de hoy/);
  assert.equal(botonesTarjeta(sinInfo)[0].type, 'FILLED');
  assert.equal(botonesTarjeta(sinInfo)[0].onClick.action.interaction, 'OPEN_DIALOG');
  assert.equal(botonesTarjeta(sinInfo)[1].text, 'No puedo');
  const completo = peticion(ritualRonda, propuestaRonda, temaPropuesto({ contexto: 'x', enlace: 'https://a.b' }));
  assert.equal(botonesTarjeta(completo)[0].onClick.action.function, 'confirmarTemaDirecto');
});

test('la oferta de sustituto lleva Sustituir, o solo quitar si no hay sustituto', () => {
  const oferta = conRonda('mensajeOfertaSustituto');
  const sale = temaPropuesto({ id: 'DR-1' });
  const con = oferta(ritualRonda, propuestaRonda, sale, temaPropuesto({ id: 'DR-5' }), 'no_puede');
  assert.equal(tituloDe(con), 'atoca@civitatis.com no puede presentar su tema');
  assert.match(contenido(con), /«Tag» \(DR-1\)/);
  assert.deepEqual(botonesTarjeta(con).map((b) => b.text), ['Sustituir', 'No sustituir']);
  const sin = oferta(ritualRonda, propuestaRonda, sale, null, 'pendiente');
  assert.equal(tituloDe(sin), 'atoca@civitatis.com no ha confirmado su tema');
  assert.deepEqual(botonesTarjeta(sin).map((b) => b.text), ['Quitarlo de la sesión']);
});

test('sin temas, se pregunta si cancelar o anunciar una sesión abierta', () => {
  const m = conRonda('mensajeSinTemas')(ritualRonda, propuestaRonda);
  assert.deepEqual(botonesTarjeta(m).map((b) => b.text), ['Cancelar la sesión', 'Anunciar sesión abierta']);
});

const conAnuncio = cargar('dominio.js', 'prioridad.js', 'confirmacion.js', 'mensajes.js');
const ritualAnuncio = { nombre: 'Design Review', actaId: 'ACTA' };

test('el anuncio dice fecha, quién facilita, los temas y enlaza el acta', () => {
  const m = conAnuncio('mensajeAnuncio')(ritualAnuncio, '2026-11-25',
    [temaPropuesto({ id: 'DR-1' }), temaPropuesto({ id: 'DR-2', duracion: 15 })], 'jcoto@civitatis.com');
  assert.equal(tituloDe(m), 'Design Review, miércoles 25 de noviembre');
  assert.match(contenido(m), /La facilita jcoto@civitatis\.com/);
  assert.match(contenido(m), /Temas \(45 min\)/);
  assert.match(contenido(m), /• «Tag» · atoca@civitatis\.com · 15 min/);
  assert.match(contenido(m), /<b>Deja tus dudas en el hilo de cada tema/);
  const boton = botonesDeTarjeta(m)[0];
  assert.equal(boton.onClick.openLink.url, 'https://docs.google.com/document/d/ACTA/edit');
});

test('el «Antes de la sesión» cambia según el tipo de feedback', () => {
  const antes = conAnuncio('antesDeLaSesion');
  const textos = ['Decidir entre opciones', 'Validar una propuesta', 'Abrir un debate', 'Informar'].map(antes);
  assert.equal(new Set(textos).size, 4);
  const m = conAnuncio('mensajeTemaAnunciado')(temaPropuesto({ tipo: 'Informar', contexto: 'Traslados', enlace: 'https://figma.com/x' }));
  const json = JSON.stringify(m.cardsV2);
  assert.match(json, /Antes de la sesión/);
  assert.match(json, /No hace falta preparar nada/);
  assert.match(json, /Traslados/);
  assert.match(json, /https:\/\/figma\.com\/x/);
});

test('un tema sin contexto ni enlace se anuncia sin esos bloques', () => {
  const json = JSON.stringify(conAnuncio('mensajeTemaAnunciado')(temaPropuesto({ contexto: '', enlace: '' })).cardsV2);
  assert.doesNotMatch(json, /Contexto/);
  assert.doesNotMatch(json, /Abrir enlace/);
});

test('la cancelación avisa de que los temas pasan con preferencia solo si los había', () => {
  const cancelar = conAnuncio('mensajeCancelacion');
  assert.match(contenido(cancelar(ritualAnuncio, '2026-11-25', true)), /vuelven al backlog con preferencia/);
  assert.doesNotMatch(contenido(cancelar(ritualAnuncio, '2026-11-25', false)), /preferencia/);
});

const temaMis = (extra) => Object.assign({ id: 'DR-001', titulo: 'Tag', estado: 'propuesto', tipo: 'Informar', duracion: 15,
  urgencia: 3, preparacion: 'Lista', fechaAlta: '2026-11-03', responsable: 'atoca@civitatis.com' }, extra);

test('/mis-temas pone arriba los temas seleccionados', () => {
  const tarjeta = conPrioridad('dialogoMisTemas')(
    [temaMis({}), temaMis({ id: 'DR-002', titulo: 'Filtros', estado: 'seleccionado' })], [], '2026-11-03', () => ({})
  );
  assert.match(tarjeta.sections[0].widgets[0].decoratedText.text, /Filtros/);
});

test('quien gestiona ve el selector, con «Mis temas» activo por defecto', () => {
  const otro = temaMis({ id: 'DR-009', responsable: 'mlopez@civitatis.com', responsableNombre: 'Marcos',
    asignado: true, proponente: 'jcoto@civitatis.com', proponenteNombre: 'Jota' });
  const dialogo = conPrioridad('dialogoMisTemas');
  const mios = dialogo([temaMis({})], [otro], '2026-11-03', () => ({}), 'mios', true);
  const selector = mios.sections[0].widgets[0].buttonList.buttons;
  assert.equal(JSON.stringify(selector.map((b) => [b.text, b.type])), JSON.stringify([['Mis temas (1)', 'FILLED'], ['Resto del Chapter (1)', 'OUTLINED']]));
  assert.match(mios.sections[1].widgets[0].decoratedText.text, /Tag/);
  const otros = dialogo([temaMis({})], [otro], '2026-11-03', () => ({ descartar: true }), 'otros', true);
  const tarjetaOtro = otros.sections.find((s) => s.widgets[0].decoratedText);
  assert.equal(tarjetaOtro.widgets[0].decoratedText.bottomLabel, 'Lo lleva Marcos · se lo asignó Jota');
  const descartar = tarjetaOtro.widgets.find((w) => w.buttonList).buttonList.buttons[0];
  assert.equal(descartar.type, 'BORDERLESS');
  assert.deepEqual(descartar.onClick.action.parameters.find((p) => p.key === 'vista').value, 'otros');
});

test('sin gestión no hay selector y el tema asignado dice quién lo asignó', () => {
  const tarjeta = conPrioridad('dialogoMisTemas')(
    [temaMis({ asignado: true, proponente: 'jcoto@civitatis.com', proponenteNombre: 'Jota' })], [], '2026-11-03', () => ({ editar: true })
  );
  assert.equal(tarjeta.sections[0].widgets[0].decoratedText.bottomLabel, 'Te lo asignó Jota');
  assert.equal(tarjeta.sections[0].widgets.find((w) => w.buttonList).buttonList.buttons[0].type, 'OUTLINED');
});

test('al volver de descartar se conserva la vista', () => {
  const dialogo = conPrioridad('dialogoConfirmarDescarte')(temaMis({}), 'otros');
  const [descartar, volver] = dialogo.sections[0].widgets[1].buttonList.buttons;
  assert.equal(descartar.type, 'FILLED');
  assert.equal(volver.onClick.action.parameters[0].value, 'otros');
});

test('la convocatoria destaca la sesión y la hora de cierre, con «Proponer tema» como botón principal', () => {
  const mensaje = conPrioridad('mensajeConvocatoria')(ritualPruebas, '2026-11-25');
  assert.equal(tituloDe(mensaje), 'Convocatoria de temas: Design Review, miércoles 25 de noviembre');
  assert.match(contenido(mensaje), /<b>Proponlo antes de las 13:00 de hoy\.<\/b>/);
  const [proponer, acta] = botonesDeTarjeta(mensaje);
  assert.equal(proponer.type, 'FILLED');
  assert.equal(acta.type, 'OUTLINED');
});

test('/hito agrupa los pasos por día, sin repetirlo, con la hora delante del nombre', () => {
  const horarios = { convocatoria: { dia: 1, hora: '11:00' }, anuncio: { dia: 2, hora: '12:00' } };
  const dialogo = conPrioridad('dialogoLanzarHito')(['convocatoria', 'sinSesion', 'anuncio'], horarios);
  assert.equal(JSON.stringify(dialogo.sections.map((s) => s.header)), JSON.stringify(['Lunes', 'Martes']));
  const [convocatoria, sinSesion] = dialogo.sections[0].widgets.map((w) => w.decoratedText);
  assert.match(convocatoria.text, /11:00.*<b>Convocatoria<\/b>/);
  assert.equal(convocatoria.topLabel, undefined);
  assert.match(sinSesion.text, /11:00.*Semana sin sesión/);
  assert.equal(convocatoria.button.onClick.action.parameters[0].value, 'convocatoria');
});

test('el martes a partir de las 11:00 la propuesta ya no pide confirmar antes de esa hora', () => {
  const mensajePropuesta = conPrioridad('mensajePropuesta');
  const propuesta = { claveRitual: 'pruebas', lunes: '2026-11-23', sesion: '2026-11-25', estado: 'pendiente' };
  const pinta = (hora) => JSON.stringify(mensajePropuesta(ritualPropuesta, propuesta, [temaPropuesto({})], [], '2026-11-24', hora).cardsV2);
  assert.match(pinta('10:59'), /Confírmala antes del martes a las 11:00/);
  assert.doesNotMatch(pinta('11:30'), /Confírmala/);
});

test('si cancela el suplente, le dice que pida al organizador que quite el evento', () => {
  const decidido = conPrioridad('mensajeSinTemasDecidido');
  assert.match(contenido(decidido('cancelar', 'Jota Coto')), /si hay que quitarlo, <b>pídeselo a Jota Coto\.<\/b>/);
  assert.match(contenido(decidido('cancelar', '')), /<b>quítalo tú si hace falta\.<\/b>/);
});

test('al suplente le explica por qué le llegan los mensajes de gestión', () => {
  const textoPorAusencia = conPrioridad('textoPorAusencia');
  const ritual = { organizador: 'jcoto@civitatis.com', suplente: 'fer@civitatis.com' };
  const nombres = { 'jcoto@civitatis.com': 'Jota Coto' };
  assert.equal(textoPorAusencia(ritual, 'fer@civitatis.com', nombres), 'Te llega a ti porque Jota Coto está fuera de la oficina.\n');
  assert.equal(textoPorAusencia(ritual, 'jcoto@civitatis.com', nombres), '');
  const sinTemas = conRonda('mensajeSinConfirmar')(Object.assign({ nombre: 'Design Review' }, ritualPropuesta), '2026-11-25',
    textoPorAusencia(ritual, 'fer@civitatis.com', nombres));
  const htmlSinTemas = sinTemas.cardsV2[0].card.sections[0].widgets[0].textParagraph.text;
  assert.match(htmlSinTemas, /^<b>Propuesta sin confirmar: Design Review, [^<]+<\/b><br><br>Te llega a ti porque Jota Coto está fuera de la oficina\.<br><br>A las /);
});

test('el aviso sin confirmar dice qué deja de pasar esta semana', () => {
  const aviso = conRonda('mensajeSinConfirmar')(Object.assign({ nombre: 'Design Review' }, ritualPropuesta), '2026-11-25', '');
  // En tarjeta: en privado Chat lee el texto como Markdown y pierde negritas y saltos.
  assert.equal(aviso.text, '');
  assert.match(aviso.fallbackText, /^Propuesta sin confirmar: Design Review, /);
  const texto = aviso.cardsV2[0].card.sections[0].widgets[0].textParagraph.text;
  assert.match(texto, /^<b>Propuesta sin confirmar: Design Review, [^<]+<\/b><br><br>A las 11:00 de hoy seguía pendiente/);
  assert.match(texto, /• No se pide confirmación a quienes llevan los temas\.<br>• No se publica el anuncio de la sesión\./);
  assert.match(texto, /Los temas siguen en el backlog\.$/);
  assert.doesNotMatch(texto, /Te llega a ti/);
});

test('/hito enseña con su clave un paso que todavía no tiene nombre', () => {
  const horarios = { convocatoria: { dia: 1, hora: '11:00' }, avisoSinNotas: { dia: 3, hora: '18:00' } };
  const dialogo = conPrioridad('dialogoLanzarHito')(['convocatoria', 'avisoSinNotas'], horarios);
  const ultima = dialogo.sections[dialogo.sections.length - 1];
  assert.equal(ultima.header, 'Miércoles');
  assert.match(ultima.widgets[0].decoratedText.text, /avisoSinNotas/);
});

test('todos los avisos van en tarjeta, con el título en negrita y en la notificación', () => {
  const ronda = conRonda;
  const tema = temaPropuesto({ id: 'DR-1' });
  const mensajes = [
    conPrioridad('mensajeConvocatoria')(ritualPruebas, '2026-11-25'),
    conPrioridad('mensajeSinSesion')(ritualPruebas, '2026-11-23'),
    ronda('mensajePeticionConfirmacion')(ritualRonda, propuestaRonda, tema),
    ronda('mensajeConfirmacionRespondida')(ritualRonda, propuestaRonda, tema, 'no_puede'),
    ronda('mensajeSustitucionResuelta')(tema, null),
    ronda('mensajeAvisoSustituto')(ritualRonda, propuestaRonda, tema),
    ronda('mensajeSinTemas')(ritualRonda, propuestaRonda),
    conAnuncio('mensajeSesionAbierta')(ritualAnuncio, '2026-11-25', 'Jota'),
    conAnuncio('mensajeTemasAplazados')(ritualAnuncio, '2026-11-25', [{ id: 'DR-1', titulo: 'Tag' }]),
    conPrioridad('textoAvisoAsignacion')(tema, 'Jota'),
  ];
  mensajes.forEach((m) => {
    assert.equal(m.text, '');
    assert.equal(tituloDe(m), m.fallbackText);
  });
  assert.match(contenido(mensajes[mensajes.length - 1]), /<b>Revisa sus datos con \/mis-temas\.<\/b>/);
});
