// Redacción de mensajes: construye tarjetas y diálogos de Chat a partir del dominio.
// Lógica pura: solo construye, no envía. Los textos fijos pasarán por revisión de Ana.

// Diálogo de alta de tema. valores: lo que ya escribió la persona (si se reabre por un
// error); errores: { campo: mensaje } de crearTema.
// edicion: { id } para usar el mismo diálogo al editar un tema existente.
// asignables: [{ email, nombre }] si quien abre el diálogo puede asignar el tema a
// otra persona; quienPropone: su email, que es el responsable por defecto.
function dialogoAltaTema(valores, errores, edicion, asignables, quienPropone) {
  valores = valores || {};
  errores = errores || {};
  const boton = edicion
    ? {
        text: 'Guardar cambios',
        onClick: { action: { function: 'guardarEdicion', parameters: [{ key: 'id', value: edicion.id }] } },
      }
    : { text: 'Proponer tema', onClick: { action: { function: 'enviarTema' } } };
  const widgets = [];

  const listaErrores = Object.values(errores);
  if (listaErrores.length) {
    widgets.push({
      textParagraph: { text: `<b>Revisa estos campos:</b><br>${listaErrores.join('<br>')}` },
    });
  }

  widgets.push(
    {
      textInput: {
        name: 'titulo',
        label: 'Título',
        type: 'SINGLE_LINE',
        value: valores.titulo || '',
      },
    },
    desplegable_('tipo', 'Tipo de feedback', TIPOS_FEEDBACK, valores.tipo || TIPOS_FEEDBACK[0]),
    {
      selectionInput: {
        name: 'duracion',
        label: 'Duración estimada',
        type: 'RADIO_BUTTON',
        items: DURACIONES_MIN.map((min) => ({
          text: `${min} minutos`,
          value: String(min),
          selected: String(valores.duracion || DURACIONES_MIN[0]) === String(min),
        })),
      },
    },
    ...campoResponsable_(asignables, valores.responsable || quienPropone, quienPropone),
    { divider: {} },
    desplegable_(
      'urgencia',
      'Urgencia (1 = puede esperar, 5 = lo necesito ya)',
      ['1', '2', '3', '4', '5'],
      String(valores.urgencia || URGENCIA_POR_DEFECTO)
    ),
    desplegable_(
      'preparacion',
      'Preparación',
      Object.values(PREPARACIONES),
      valores.preparacion || PREPARACIONES.laTendre
    ),
    {
      textParagraph: {
        text:
          'La urgencia sube un punto cada 3 semanas que el tema espera. ' +
          'Un tema con «Falta preparación» no entra en la propuesta del lunes: cámbialo en /mis-temas cuando esté listo.',
      },
    },
    { textParagraph: { text: '<b>Opcional.</b> Puedes añadir el contexto y el enlace ahora o al confirmar tu tema.' } },
    {
      textInput: {
        name: 'contexto',
        label: 'Contexto',
        type: 'MULTIPLE_LINE',
        hintText: 'Qué está en juego y qué necesitas del Chapter. Admite varias líneas.',
        value: valores.contexto || '',
      },
    },
    {
      textInput: {
        name: 'enlace',
        label: 'Enlace (Figma, Jira…)',
        type: 'SINGLE_LINE',
        value: valores.enlace || '',
      },
    },
    {
      buttonList: {
        buttons: [boton],
      },
    }
  );

  const titulo = edicion ? `Editar ${edicion.id}` : 'Proponer un tema';
  return { header: { title: titulo }, sections: [{ widgets }] };
}

// Diálogo con un único aviso, para cuando un comando que abre diálogo no puede hacerlo.
function dialogoAviso(texto) {
  return { header: { title: 'Rituales del Chapter UX' }, sections: [{ widgets: [{ textParagraph: { text: texto } }] }] };
}

// Texto que recibe quien propone, solo visible para esa persona.
function textoTemaGuardado(tema) {
  return (
    `Tema guardado en el backlog: «${tema.titulo}» (${tema.id}).\n` +
    `${tema.tipo} · ${tema.duracion} min · urgencia ${tema.urgencia} · ${preparacionEnTercera_(tema.preparacion)}.\n\n` +
    'Cada lunes a las 13:00 se eligen los temas de la sesión de esa semana. Si entra el tuyo, ' +
    'el martes a las 11:00 te pediremos que confirmes que lo llevas.\n\n' +
    'Esa petición te llega por el chat con Rituales del Chapter UX: si aún no lo has abierto, ábrelo.'
  );
}

// Colores de la paleta base de Odisea (foundations/colors). Se usan los tonos oscuros
// para que el texto y los botones rellenos pasen contraste AA sobre blanco. Chat solo
// admite color en el texto y en los botones rellenos: ni tipografía ni radios.
const COLORES_ = {
  marca: '#C2044B', // Pink 700
  textoSecundario: '#666666', // Neutral 600
  exito: '#00825B', // Green 700
  info: '#055A80', // Blue 900
  aviso: '#C2044B', // Pink 700
  error: '#C53F37', // Red 700
};

// Cómo se pinta cada estado en /mis-temas, y en qué orden: lo que va a sesión, arriba.
const ESTILO_ESTADO_ = {
  [ESTADOS.seleccionado]: { orden: 0, icono: 'event_available', color: 'exito' },
  [ESTADOS.reabierto]: { orden: 1, icono: 'replay', color: 'aviso' },
  [ESTADOS.propuesto]: { orden: 2, icono: 'schedule', color: 'info' },
  [ESTADOS.tratado]: { orden: 3, icono: 'task_alt', color: 'textoSecundario' },
  [ESTADOS.resuelto]: { orden: 4, icono: 'check_circle', color: 'textoSecundario' },
};
const ESTILO_POR_DEFECTO_ = { orden: 9, icono: 'description', color: 'textoSecundario' };

const VISTAS_MIS_TEMAS = { mios: 'mios', otros: 'otros' };

// Diálogo de /mis-temas. propios: temas de los que la persona es responsable.
// otros: resto del backlog abierto, solo para el organizador y el suplente; si hay,
// un selector arriba cambia entre las dos vistas. vista: VISTAS_MIS_TEMAS, por defecto mios.
// permisos(tema) devuelve { editar, descartar } para pintar solo los botones válidos.
function dialogoMisTemas(propios, otros, hoy, permisos, vista, verOtros) {
  const enOtros = verOtros && vista === VISTAS_MIS_TEMAS.otros;
  const sections = [];
  if (verOtros) sections.push(selectorVista_(enOtros ? VISTAS_MIS_TEMAS.otros : VISTAS_MIS_TEMAS.mios, propios.length, otros.length));
  const temas = ordenarPorEstado_(enOtros ? otros : propios);
  if (enOtros && temas.length) {
    sections.push(parrafo_(gris_('Puedes descartar los temas que dejen de tener sentido.')));
  }
  if (!temas.length) {
    sections.push(parrafo_(enOtros
      ? 'Ahora mismo no hay temas de otras personas del Chapter.'
      : 'Todavía no tienes temas. Usa /tema para proponer el primero.'));
  }
  const vistaActual = enOtros ? VISTAS_MIS_TEMAS.otros : VISTAS_MIS_TEMAS.mios;
  temas.forEach((tema) => sections.push(seccionTema_(tema, hoy, permisos(tema), enOtros, vistaActual)));
  // El título dice qué vista se ve: el selector solo lo marca con relleno y color.
  return { header: { title: enOtros ? 'Resto del Chapter' : 'Mis temas' }, sections };
}

function selectorVista_(vista, nPropios, nOtros) {
  const opcion = (valor, texto) => {
    const activa = vista === valor;
    return Object.assign(
      {
        text: texto,
        type: activa ? 'FILLED' : 'OUTLINED',
        onClick: { action: { function: 'cambiarVistaMisTemas', parameters: [{ key: 'vista', value: valor }] } },
      },
      activa ? { color: colorRgb_(COLORES_.marca) } : {}
    );
  };
  return {
    widgets: [{
      buttonList: {
        buttons: [
          opcion(VISTAS_MIS_TEMAS.mios, `Mis temas (${nPropios})`),
          opcion(VISTAS_MIS_TEMAS.otros, `Resto del Chapter (${nOtros})`),
        ],
      },
    }],
  };
}

function ordenarPorEstado_(temas) {
  const orden = (t) => (ESTILO_ESTADO_[t.estado] || ESTILO_POR_DEFECTO_).orden;
  return temas.slice().sort((a, b) => orden(a) - orden(b));
}

function parrafo_(texto) {
  return { widgets: [{ textParagraph: { text: texto } }] };
}

function gris_(texto) {
  return `<font color="${COLORES_.textoSecundario}">${texto}</font>`;
}

function colorRgb_(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255, alpha: 1 };
}

function dialogoConfirmarDescarte(tema, vista) {
  return {
    header: { title: 'Descartar tema' },
    sections: [
      {
        widgets: [
          {
            textParagraph: {
              text: `¿Descartas «${tema.titulo}» (${tema.id})? Saldrá del backlog y no se tratará en ninguna sesión. Si cambias de idea, tendrás que proponerlo de nuevo.`,
            },
          },
          {
            buttonList: {
              buttons: [
                {
                  text: 'Descartar',
                  type: 'FILLED',
                  color: colorRgb_(COLORES_.error),
                  onClick: { action: { function: 'descartarMiTema', parameters: [{ key: 'id', value: tema.id }] } },
                },
                {
                  text: 'Volver',
                  type: 'BORDERLESS',
                  onClick: {
                    action: {
                      function: 'volverAMisTemas',
                      parameters: [{ key: 'vista', value: vista || VISTAS_MIS_TEMAS.mios }],
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

// Aviso privado al responsable de un tema asignado.
function textoAvisoAsignacion(tema, quienAsigna) {
  return aviso_('asignacion', {
    titulo: `${quienAsigna} te ha asignado un tema para la Design Review`,
    parrafos: [
      `«${tema.titulo}» (${tema.id})`,
      'Eres su responsable: lo preparas y lo presentas. Cuando entre en una sesión, te pediremos que ' +
        'confirmes que lo llevas o que avises de que no puedes.',
      '<b>Revisa sus datos con /mis-temas.</b>',
    ],
  });
}

// Nombres de las personas en los textos. nombres: { email: nombre } de los miembros
// del espacio; a quien no esté (o si no se han podido leer) se le nombra por su email.
function conNombres(temas, nombres) {
  return temas.map((t) =>
    Object.assign({}, t, {
      responsableNombre: nombres[t.responsable] || t.responsable,
      proponenteNombre: nombres[t.proponente] || t.proponente,
    })
  );
}

function responsableDe_(tema) {
  return tema.responsableNombre || tema.responsable;
}

function proponenteDe_(tema) {
  return tema.proponenteNombre || tema.proponente;
}

// Primera línea de los mensajes de gestión que le llegan al suplente: por qué le llegan.
// Vacía si le llegan al organizador.
function textoPorAusencia(ritual, destinatario, nombres) {
  if (destinatario === ritual.organizador) return '';
  const quien = (nombres || {})[ritual.organizador] || ritual.organizador;
  return `Te llega a ti porque ${quien} está fuera de la oficina.\n`;
}

// Preparación en tercera persona, para tarjetas que hablan de otra persona: «Lista»
// suelto se confunde y «La tendré» está en primera persona.
function preparacionEnTercera_(preparacion) {
  const textos = {
    [PREPARACIONES.lista]: 'preparación lista',
    [PREPARACIONES.laTendre]: 'la tendrá para la sesión',
    [PREPARACIONES.falta]: 'falta preparación',
  };
  return textos[preparacion] || preparacion;
}

// Respuesta a quien asigna, según se haya podido avisar o no al responsable. Texto
// plano: párrafos separados por una línea en blanco, que Chat respeta siempre.
function textoTemaAsignado(tema, avisado) {
  const quien = responsableDe_(tema);
  const aviso = avisado
    ? `Se ha avisado a ${quien} por mensaje privado.`
    : `No se ha podido avisar a ${quien}: todavía no ha abierto un chat con la app. Avísale tú y pídele que lo abra. ` +
      'Mientras no lo abra, no recibirá la petición de confirmación del martes.';
  return `Tema «${tema.titulo}» (${tema.id}) asignado a ${quien}.\n\n${aviso}`;
}

function textoTemaEditado(tema) {
  return `Tema ${tema.id} actualizado: «${tema.titulo}».`;
}

function textoTemaDescartado(tema) {
  return `Tema ${tema.id} descartado: «${tema.titulo}».`;
}

// Tarjeta de un tema en /mis-temas: título y estado primero, después quién lo lleva y
// quién lo asignó, el detalle en gris y los botones (Editar con borde, Descartar sin él).
function seccionTema_(tema, hoy, permisos, ajeno, vista) {
  const estilo = ESTILO_ESTADO_[tema.estado] || ESTILO_POR_DEFECTO_;
  const estado = tema.estado.charAt(0).toUpperCase() + tema.estado.slice(1);
  const detalle = [
    tema.tipo,
    `${tema.duracion} min`,
    `urgencia ${urgenciaEfectiva(tema, hoy)}`,
    preparacionEnTercera_(tema.preparacion),
  ].join(' · ');
  const cabecera = {
    startIcon: { materialIcon: { name: estilo.icono }, altText: estado },
    topLabel: tema.fechaAlta ? `${tema.id} · creado el ${fechaCorta(tema.fechaAlta)}` : tema.id,
    text: `<b>${tema.titulo}</b><br><font color="${COLORES_[estilo.color]}"><b>${estado}</b></font>`,
    wrapText: true,
  };
  const autoria = autoriaDe_(tema, ajeno);
  if (autoria) cabecera.bottomLabel = autoria;
  const widgets = [{ decoratedText: cabecera }, { textParagraph: { text: gris_(detalle) } }];
  const parametros = [{ key: 'id', value: tema.id }, { key: 'vista', value: vista || VISTAS_MIS_TEMAS.mios }];
  const botones = [];
  if (permisos.editar) {
    botones.push({
      text: 'Editar',
      type: 'OUTLINED',
      onClick: { action: { function: 'editarMiTema', parameters: parametros } },
    });
  }
  if (permisos.descartar) {
    botones.push({
      text: 'Descartar',
      type: 'BORDERLESS',
      onClick: { action: { function: 'pedirDescarte', parameters: parametros } },
    });
  }
  if (botones.length) widgets.push({ buttonList: { buttons: botones } });
  return { widgets };
}

// Quién lleva el tema y quién se lo asignó, en una línea. Vacía si es tuyo y lo propusiste tú.
function autoriaDe_(tema, ajeno) {
  if (!ajeno) return tema.asignado ? `Te lo asignó ${proponenteDe_(tema)}` : '';
  const lleva = `Lo lleva ${responsableDe_(tema)}`;
  return tema.asignado ? `${lleva} · se lo asignó ${proponenteDe_(tema)}` : lleva;
}

function campoResponsable_(asignables, seleccionado, quienPropone) {
  if (!asignables || !asignables.length) return [];
  return [
    {
      selectionInput: {
        name: 'responsable',
        label: 'Responsable (asígnalo a otra persona si hace falta)',
        type: 'DROPDOWN',
        items: asignables.map((p) => ({
          text: p.email === quienPropone ? `${p.nombre} (tú)` : p.nombre,
          value: p.email,
          selected: p.email === seleccionado,
        })),
      },
    },
  ];
}

function desplegable_(nombre, etiqueta, opciones, seleccionada) {
  return {
    selectionInput: {
      name: nombre,
      label: etiqueta,
      type: 'DROPDOWN',
      items: opciones.map((opcion) => ({
        text: opcion,
        value: opcion,
        selected: opcion === seleccionada,
      })),
    },
  };
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

// 'AAAA-MM-DD' → 'miércoles 25 de noviembre'.
function fechaLarga(fecha) {
  const d = new Date(`${fecha}T00:00:00Z`);
  return `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}

// 'AAAA-MM-DD' → '3 nov 2026'.
function fechaCorta(fecha) {
  const d = new Date(`${fecha}T00:00:00Z`);
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
}

// Convocatoria del lunes: mensaje con botón que abre el diálogo de alta.
// ritual: { nombre, hitos }; sesion: fecha de la sesión de la semana.
function mensajeConvocatoria(ritual, sesion) {
  const cierre = ritual.hitos.propuesta.hora;
  return aviso_('convocatoria', {
    titulo: `Convocatoria de temas: ${ritual.nombre}, ${fechaLarga(sesion)}`,
    parrafos: [
      `¿Quieres traer un tema? <b>Proponlo antes de las ${cierre} de hoy.</b><br>` +
        'Si llega más tarde, se valorará para la siguiente sesión.',
    ],
    botones: [principal_(botonProponer_()), secundario_(botonActa_(ritual))],
  });
}

// Enlace al Documento de sesiones, para llegar a lo acordado en sesiones anteriores.
function urlActa(ritual) {
  return `https://docs.google.com/document/d/${ritual.actaId}/edit`;
}

function botonActa_(ritual) {
  return { text: 'Ver acuerdos anteriores', onClick: { openLink: { url: urlActa(ritual) } } };
}

// Aviso del lunes cuando esa semana no hay sesión. lunes: 'AAAA-MM-DD'.
function mensajeSinSesion(ritual, lunes) {
  return aviso_('sin-sesion', {
    titulo: `Esta semana no hay ${ritual.nombre}`,
    parrafos: [
      'No hay convocatoria de temas. Los temas del backlog siguen ahí para la próxima sesión.',
      '¿Tienes un tema? Puedes proponerlo cuando quieras.',
    ],
    botones: [secundario_(botonProponer_())],
  });
}

function botonProponer_() {
  return { text: 'Proponer tema', onClick: { action: { function: 'abrirAltaTema', interaction: 'OPEN_DIALOG' } } };
}

// Pasos que se pueden lanzar con /hito. nombre y que: lo que lee quien lanza el paso.
// comoHito: de qué hito toma la hora («Semana sin sesión» va en lugar de la convocatoria).
const PASOS_MANUALES_ = [
  { hito: 'convocatoria', nombre: 'Convocatoria', que: 'Publica en el espacio la llamada a proponer temas.' },
  { hito: 'sinSesion', nombre: 'Semana sin sesión', que: 'Publica en el espacio que esta semana no hay sesión. Sustituye a la convocatoria.', comoHito: 'convocatoria' },
  { hito: 'propuesta', nombre: 'Propuesta de temas', que: 'Te envía la propuesta de temas para que la confirmes.' },
  { hito: 'confirmacion', nombre: 'Confirmación de responsables', que: 'Pide a cada responsable que confirme su tema.' },
  { hito: 'plazoSustitucion', nombre: 'Plazo de sustitución', que: 'Ofrece un sustituto para cada tema que no se va a presentar.' },
  { hito: 'anuncio', nombre: 'Anuncio de la sesión', que: 'Anuncia la sesión en el espacio, con un hilo por tema.' },
];

function nombreDePaso(hito) {
  const paso = PASOS_MANUALES_.find((p) => p.hito === hito);
  return paso ? paso.nombre : hito;
}

// Diálogo de /hito: una sección por día y una fila de dos líneas por paso (hora y nombre,
// y debajo qué hace), para que quepa sin scroll. hitos: los que se pueden lanzar;
// horarios: ritual.hitos ({ hito: { dia, hora } }).
function dialogoLanzarHito(hitos, horarios) {
  // Un hito con manejador pero sin entrada en PASOS_MANUALES_ sale igual, con su clave,
  // para que no desaparezca de /hito sin que nadie lo note.
  const conocidos = PASOS_MANUALES_.filter((p) => hitos.includes(p.hito));
  const nuevos = hitos.filter((h) => !PASOS_MANUALES_.some((p) => p.hito === h)).map((h) => ({ hito: h, nombre: h, que: '' }));
  const pasos = conocidos.concat(nuevos)
    .map((p) => Object.assign({ cuando: (horarios || {})[p.comoHito || p.hito] || {} }, p));
  const dias = [...new Set(pasos.map((p) => p.cuando.dia))];
  const sections = dias.map((dia) => ({
    header: dia === undefined ? 'Otros' : mayuscula_(DIAS_SEMANA[dia % 7]),
    widgets: pasos.filter((p) => p.cuando.dia === dia).map((p) => ({
      decoratedText: {
        text: p.cuando.hora ? `${gris_(p.cuando.hora)}  <b>${p.nombre}</b>` : `<b>${p.nombre}</b>`,
        bottomLabel: p.que || undefined,
        wrapText: true,
        button: {
          text: 'Lanzar',
          type: 'OUTLINED',
          onClick: { action: { function: 'lanzarHitoManual', parameters: [{ key: 'hito', value: p.hito }] } },
        },
      },
    })),
  }));
  return { sections };
}

function antesDelPlazo_(hoy, hora, fechaPlazo, horaPlazo) {
  return hoy < fechaPlazo || (hoy === fechaPlazo && (!hora || hora < horaPlazo));
}

// Fecha 'AAAA-MM-DD' de un hito ({ dia: 1 = lunes }) en la semana que empieza en lunes.
function fechaDeHito_(lunes, cuando) {
  const d = new Date(`${lunes}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + cuando.dia - 1);
  return d.toISOString().slice(0, 10);
}

// Día de la semana de un hito ({ dia: 1 = lunes }) para los textos.
function diaDeHito_(cuando) {
  return DIAS_SEMANA[cuando.dia % 7];
}

// Tarjeta privada de la propuesta de selección.
// propuesta: { claveRitual, lunes, sesion, estado: 'pendiente' | 'confirmada', confirmadaPor }
// seleccion, sustitutos: temas completos; hoy: 'AAAA-MM-DD'.
// hora: 'HH:mm' de ahora; sin ella, el plazo se compara solo por fecha.
function mensajePropuesta(ritual, propuesta, seleccion, sustitutos, hoy, hora) {
  const minutos = seleccion.reduce((suma, t) => suma + t.duracion, 0);
  const confirmada = propuesta.estado === 'confirmada';
  const plazo = ritual.hitos.confirmacion;
  const cuandoPlazo = `el ${diaDeHito_(plazo)} a las ${plazo.hora}`;
  const parametros = [
    { key: 'ritual', value: propuesta.claveRitual },
    { key: 'lunes', value: propuesta.lunes },
  ];
  const fecha = `${ritual.nombre}, ${fechaLarga(propuesta.sesion)}`;
  const porAusencia =
    propuesta.enSustitucion && !confirmada
      ? `Te llega a ti porque ${propuesta.organizadorNombre || ritual.organizador} está fuera de la oficina.`
      : '';

  // Lo que hay que hacer va arriba, tras el título.
  const parrafos = [];
  if (!seleccion.length) {
    parrafos.push(
      'No hay ningún tema del backlog que se pueda proponer: los que tienen «Falta preparación» no entran. ' +
        `Si alguno se prepara a tiempo, <b>añádelo antes del ${diaDeHito_(plazo)} a las ${plazo.hora}</b> ` +
        'o esta semana no habrá temas que anunciar.'
    );
  } else if (confirmada) {
    parrafos.push(`${mayuscula_(cuandoPlazo)} pediremos a cada responsable que confirme su tema.`);
  } else if (antesDelPlazo_(hoy, hora, fechaDeHito_(propuesta.lunes, plazo), plazo.hora)) {
    // Si el plazo ya ha pasado (una propuesta lanzada a mano), no se menciona.
    parrafos.push(
      `<b>Confírmala antes del ${diaDeHito_(plazo)} a las ${plazo.hora}.</b> Entonces pediremos a cada ` +
        'responsable que confirme su tema. Si no la confirmas, esta semana no se anunciará ningún tema.'
    );
  }

  const widgets = seleccion.map((t) => {
    const detalle = [`responsable: ${responsableDe_(t)}`, `urgencia ${urgenciaEfectiva(t, hoy)}`, preparacionEnTercera_(t.preparacion)];
    if (t.preferencia) detalle.push('aplazado de la sesión anterior');
    return {
      decoratedText: {
        topLabel: `${t.id} · ${t.duracion} min · ${t.tipo}`,
        text: t.titulo,
        bottomLabel: detalle.join(' · '),
        wrapText: true,
      },
    };
  });
  if (seleccion.length) {
    const pie = [`Ocupan ${minutos} de los ${ritual.duracionSesionMin} minutos de la sesión.`];
    if (sustitutos.length && !confirmada) {
      pie.push(`Sustitutos si alguien no confirma: ${sustitutos.map((t) => `«${t.titulo}» (${t.id})`).join(', ')}.`);
    }
    widgets.push({ textParagraph: { text: gris_(pie.join('<br>')) } });
  }

  const botones = [];
  if (!confirmada) {
    const abrir = (funcion) => ({ action: { function: funcion, parameters: parametros, interaction: 'OPEN_DIALOG' } });
    if (seleccion.length)
      botones.push(principal_({ text: 'Confirmar', onClick: { action: { function: 'confirmarPropuesta', parameters: parametros } } }));
    const cambiar = { text: seleccion.length ? 'Cambiar tema' : 'Añadir tema', onClick: abrir('abrirCambioTema') };
    botones.push(seleccion.length ? secundario_(cambiar) : principal_(cambiar));
    if (seleccion.length > 1) botones.push(secundario_({ text: 'Dejar solo uno', onClick: abrir('abrirSoloUno') }));
  }

  return aviso_('propuesta', {
    titulo: confirmada ? `Propuesta confirmada: ${fecha}` : `Propuesta de temas: ${fecha}`,
    porAusencia,
    parrafos,
    widgets,
    botones,
  });
}

// Diálogo de «Cambiar tema»: qué sale (o ninguno, para añadir) y qué entra.
// fuera: candidatos del backlog que no están en la selección, por prioridad.
function dialogoCambiarTema(seleccion, fuera, parametros, errores) {
  const etiqueta = (t) => `${t.id} · ${t.duracion} min · ${t.titulo}`;
  const widgets = [];
  const listaErrores = Object.values(errores || {});
  if (listaErrores.length) widgets.push({ textParagraph: { text: `<b>No se ha podido cambiar:</b><br>${listaErrores.join('<br>')}` } });
  if (!fuera.length) {
    widgets.push({ textParagraph: { text: 'No hay más temas preparados en el backlog.' } });
    return { header: { title: 'Cambiar tema' }, sections: [{ widgets }] };
  }
  widgets.push(
    {
      selectionInput: {
        name: 'sale',
        label: 'Quitar de la propuesta',
        type: 'DROPDOWN',
        items: [{ text: 'Ninguno (solo añadir, si cabe)', value: '', selected: !seleccion.length }].concat(
          seleccion.map((t, i) => ({ text: etiqueta(t), value: t.id, selected: i === 0 }))
        ),
      },
    },
    {
      selectionInput: {
        name: 'entra',
        label: 'Añadir en su lugar',
        type: 'DROPDOWN',
        items: fuera.map((t, i) => ({ text: etiqueta(t), value: t.id, selected: i === 0 })),
      },
    },
    {
      buttonList: {
        buttons: [{ text: 'Aplicar cambio', onClick: { action: { function: 'aplicarCambioTema', parameters: parametros } } }],
      },
    }
  );
  return { header: { title: 'Cambiar tema' }, sections: [{ widgets }] };
}

// Diálogo de «Solo uno»: elige el único tema que se queda.
function dialogoSoloUno(seleccion, parametros) {
  return {
    header: { title: 'Dejar solo un tema' },
    sections: [
      {
        widgets: [
          {
            selectionInput: {
              name: 'queda',
              label: 'Tema que se queda (tendrá toda la sesión)',
              type: 'RADIO_BUTTON',
              items: seleccion.map((t, i) => ({ text: `${t.id} · ${t.titulo}`, value: t.id, selected: i === 0 })),
            },
          },
          {
            buttonList: {
              buttons: [{ text: 'Dejar solo este', onClick: { action: { function: 'aplicarSoloUno', parameters: parametros } } }],
            },
          },
        ],
      },
    ],
  };
}

// Aviso del martes cuando la propuesta no se confirmó.
function mensajeSinConfirmar(ritual, sesion, porAusencia) {
  return aviso_('sin-confirmar', {
    titulo: `Propuesta sin confirmar: ${ritual.nombre}, ${fechaLarga(sesion)}`,
    porAusencia,
    parrafos: [
      `A las ${ritual.hitos.confirmacion.hora} de hoy seguía pendiente, así que esta semana:<br>` +
        vinetas_(['No se pide confirmación a quienes llevan los temas.', 'No se publica el anuncio de la sesión.']),
      'Los temas siguen en el backlog.',
    ],
  });
}

// Parámetros comunes de los botones de la ronda de confirmación.
function parametrosRonda_(propuesta, extra) {
  return [
    { key: 'ritual', value: propuesta.claveRitual },
    { key: 'lunes', value: propuesta.lunes },
  ].concat(Object.keys(extra || {}).map((key) => ({ key, value: extra[key] })));
}

function tarjeta_(cardId, widgets) {
  return [{ cardId, card: { sections: [{ widgets }] } }];
}

// Mensaje de la app en tarjeta: título en negrita, la línea de ausencia si le llega al
// suplente, los párrafos (HTML; la negrita, solo para lo que hay que hacer o saber) y
// después otros widgets y los botones. No se usa el texto del mensaje: en los privados
// Chat lo lee como Markdown (*x* sale en cursiva y se pierden los saltos de línea).
// fallbackText es lo que se ve en las notificaciones. text: '' borra el texto al
// repintar mensajes enviados con la versión anterior.
function aviso_(cardId, { titulo, porAusencia, parrafos, widgets, botones }) {
  const cabecera = [`<b>${titulo}</b>`];
  if (porAusencia && porAusencia.trim()) cabecera.push(porAusencia.trim());
  const lista = [{ textParagraph: { text: cabecera.concat(parrafos || []).join('<br><br>') } }]
    .concat(widgets || []);
  if (botones && botones.length) lista.push(botones_(botones));
  return { text: '', fallbackText: titulo, cardsV2: tarjeta_(cardId, lista) };
}

// Botón principal (la acción que se espera) y secundario.
function principal_(boton) {
  return Object.assign({ type: 'FILLED', color: colorRgb_(COLORES_.marca) }, boton);
}

function secundario_(boton) {
  return Object.assign({ type: 'OUTLINED' }, boton);
}

function vinetas_(lineas) {
  return lineas.map((l) => `• ${l}`).join('<br>');
}

function botones_(lista) {
  return { buttonList: { buttons: lista } };
}

// Petición del martes al responsable de un tema seleccionado. Si a su tema le falta
// el contexto o el enlace, «Lo llevo» abre un diálogo para completarlos.
function mensajePeticionConfirmacion(ritual, propuesta, tema) {
  const plazo = ritual.hitos.plazoSustitucion;
  const parametros = parametrosRonda_(propuesta, { id: tema.id });
  const faltaInfo = !tema.contexto || !tema.enlace;
  const llevo = faltaInfo
    ? { text: 'Lo llevo', onClick: { action: { function: 'abrirConfirmacionTema', parameters: parametros, interaction: 'OPEN_DIALOG' } } }
    : { text: 'Lo llevo', onClick: { action: { function: 'confirmarTemaDirecto', parameters: parametros } } };
  const accion =
    `<b>Confirma antes de las ${plazo.hora} de hoy que lo llevas preparado.</b> Tendrás ${tema.duracion} min.` +
    (faltaInfo ? '<br>Al confirmarlo, añade el contexto y el enlace para que el Chapter llegue preparado.' : '');
  return aviso_('confirmacion', {
    titulo: `Tu tema entra en la ${ritual.nombre} del ${fechaLarga(propuesta.sesion)}`,
    parrafos: [accion],
    widgets: [
      {
        decoratedText: {
          topLabel: `${tema.id} · ${tema.duracion} min · ${tema.tipo}`,
          text: tema.titulo,
          bottomLabel: preparacionEnTercera_(tema.preparacion),
          wrapText: true,
        },
      },
      { textParagraph: { text: gris_('Si no puedes o no respondes a tiempo, se decidirá si otro tema ocupa su lugar.') } },
    ],
    botones: [
      principal_(llevo),
      secundario_({ text: 'No puedo', onClick: { action: { function: 'noPuedoTema', parameters: parametros } } }),
    ],
  });
}

// Diálogo de «Lo llevo» cuando faltan contexto o enlace.
function dialogoConfirmarTema(tema, parametros, errores) {
  const widgets = [];
  const listaErrores = Object.values(errores || {});
  if (listaErrores.length) widgets.push({ textParagraph: { text: `<b>Revisa esto:</b><br>${listaErrores.join('<br>')}` } });
  widgets.push(
    { textParagraph: { text: `Confirmas que llevas <b>«${tema.titulo}»</b> (${tema.id}). Añade el contexto y el enlace para que el Chapter llegue preparado. Son opcionales.` } },
    {
      textInput: {
        name: 'contexto',
        label: 'Contexto',
        type: 'MULTIPLE_LINE',
        hintText: 'Qué está en juego y qué necesitas del Chapter. Admite varias líneas.',
        value: tema.contexto || '',
      },
    },
    { textInput: { name: 'enlace', label: 'Enlace (Figma, Jira…)', type: 'SINGLE_LINE', value: tema.enlace || '' } },
    botones_([{ text: 'Confirmar', onClick: { action: { function: 'guardarConfirmacionTema', parameters: parametros } } }])
  );
  return { header: { title: 'Confirmar tu tema' }, sections: [{ widgets }] };
}

// La petición, ya respondida, sin botones.
function mensajeConfirmacionRespondida(ritual, propuesta, tema, respuesta) {
  return respuesta === CONFIRMACION.confirmado
    ? aviso_('confirmacion', {
        titulo: `Confirmado: llevas «${tema.titulo}» a la ${ritual.nombre} del ${fechaLarga(propuesta.sesion)}`,
        parrafos: [
          `Hoy a las ${ritual.hitos.anuncio.hora} se anuncia en el espacio y el Chapter podrá dejarte dudas en el hilo del tema.`,
        ],
      })
    : aviso_('confirmacion', {
        titulo: `Entendido: «${tema.titulo}» no irá a la sesión del ${fechaLarga(propuesta.sesion)}`,
        parrafos: ['Vuelve al backlog. Puedes verlo en /mis-temas.'],
      });
}

// Oferta de sustituto para el organizador (o el suplente). motivo: 'no_puede' | 'sin_respuesta'.
// porAusencia: texto de textoPorAusencia, si le llega al suplente.
function mensajeOfertaSustituto(ritual, propuesta, sale, entra, motivo, porAusencia) {
  const limite = ritual.hitos.anuncio.hora;
  const parametros = parametrosRonda_(propuesta, { sale: sale.id, entra: entra ? entra.id : '' });
  const widgets = [];
  const botones = [];
  if (entra) {
    widgets.push({
      decoratedText: {
        topLabel: `Lo sustituiría · ${entra.id} · ${entra.duracion} min · ${entra.tipo}`,
        text: entra.titulo,
        bottomLabel:
          entra.responsable === sale.responsable
            ? `responsable: también ${responsableDe_(entra)} · ${preparacionEnTercera_(entra.preparacion)}`
            : `responsable: ${responsableDe_(entra)} · ${preparacionEnTercera_(entra.preparacion)}`,
        wrapText: true,
      },
    });
    botones.push(
      principal_({ text: 'Sustituir', onClick: { action: { function: 'aplicarSustitucion', parameters: parametros } } }),
      secundario_({ text: 'No sustituir', onClick: { action: { function: 'rechazarSustitucion', parameters: parametros } } })
    );
  } else {
    widgets.push({ textParagraph: { text: 'No hay ningún tema con preparación «Lista» que quepa en su lugar.' } });
    botones.push(
      secundario_({ text: 'Quitarlo de la sesión', onClick: { action: { function: 'rechazarSustitucion', parameters: parametros } } })
    );
  }
  return aviso_('sustitucion', {
    titulo:
      motivo === CONFIRMACION.noPuede
        ? `${responsableDe_(sale)} no puede presentar su tema`
        : `${responsableDe_(sale)} no ha confirmado su tema`,
    porAusencia,
    parrafos: [
      `«${sale.titulo}» (${sale.id})`,
      `<b>Decide antes de las ${limite}</b>, cuando se anuncia la sesión. Si no sustituyes o no decides, el tema sale de la sesión.`,
    ],
    widgets,
    botones,
  });
}

// La oferta ya resuelta, sin botones.
function mensajeSustitucionResuelta(sale, entra) {
  return entra
    ? aviso_('sustitucion', { titulo: 'Sustituido', parrafos: [`«${entra.titulo}» (${entra.id}) entra en lugar de «${sale.titulo}» (${sale.id}).`] })
    : aviso_('sustitucion', { titulo: 'Sin sustituto', parrafos: [`«${sale.titulo}» (${sale.id}) sale de la sesión.`] });
}

// Aviso al responsable de un tema que entra como sustituto.
function mensajeAvisoSustituto(ritual, propuesta, tema) {
  return aviso_('aviso-sustituto', {
    titulo: `Tu tema entra en la ${ritual.nombre} del ${fechaLarga(propuesta.sesion)}`,
    parrafos: [
      `«${tema.titulo}» (${tema.id}) ocupa el lugar de otro tema que no podrá presentarse. ` +
        'Como lo tenías listo, no hace falta que lo confirmes.',
      `Se anuncia hoy a las ${ritual.hitos.anuncio.hora}. <b>Si no puedes llevarlo, avisa antes a quien organiza la sesión.</b>`,
    ],
  });
}

// Cuando no queda ningún tema: cancelar la sesión o anunciarla como abierta. Los dos
// botones pesan igual: es una decisión, no hay una opción esperada.
function mensajeSinTemas(ritual, propuesta, porAusencia) {
  const parametros = (decision) => parametrosRonda_(propuesta, { decision });
  return aviso_('sin-temas', {
    titulo: `No queda ningún tema confirmado: ${ritual.nombre}, ${fechaLarga(propuesta.sesion)}`,
    porAusencia,
    parrafos: [
      `<b>Decide antes de las ${ritual.hitos.anuncio.hora}</b> si cancelas la sesión o la anuncias como sesión abierta, ` +
        'sin temas preparados. Si no decides, no se anunciará nada.',
    ],
    botones: [
      secundario_({ text: 'Cancelar la sesión', onClick: { action: { function: 'decidirSinTemas', parameters: parametros('cancelar') } } }),
      secundario_({ text: 'Anunciar sesión abierta', onClick: { action: { function: 'decidirSinTemas', parameters: parametros('abierta') } } }),
    ],
  });
}

// organizador: nombre de quien organiza si decide el suplente, que no puede tocar su
// calendario; vacío si decide el propio organizador.
function mensajeSinTemasDecidido(decision, organizador) {
  if (decision !== 'cancelar') {
    return aviso_('sin-temas', {
      titulo: 'Sesión abierta',
      parrafos: ['Se anunciará en el espacio a la hora del anuncio, sin temas preparados.'],
    });
  }
  const calendario = organizador
    ? `El evento del calendario no se toca: si hay que quitarlo, <b>pídeselo a ${organizador}.</b>`
    : 'El evento del calendario no se toca: <b>quítalo tú si hace falta.</b>';
  return aviso_('sin-temas', {
    titulo: 'Sesión cancelada',
    parrafos: [`Se avisará en el espacio a la hora del anuncio. ${calendario}`],
  });
}

// Qué preparar antes de la sesión según el tipo de feedback.
const ANTES_DE_LA_SESION = {
  'Decidir entre opciones': 'Revisa las opciones y llega con una preferencia razonada.',
  'Validar una propuesta': 'Revisa la propuesta y apunta lo que te haga dudar.',
  'Abrir un debate': 'Piensa tu postura y trae algún ejemplo que la apoye.',
  Informar: 'Basta con echar un vistazo al enlace. No hace falta preparar nada.',
};

function antesDeLaSesion(tipo) {
  return ANTES_DE_LA_SESION[tipo] || 'Echa un vistazo al contexto y al enlace antes de la sesión.';
}

// Cabecera del anuncio del martes. facilita: nombre (o email) de quien facilita la sesión.
function mensajeAnuncio(ritual, sesion, temas, facilita) {
  const minutos = temas.reduce((suma, t) => suma + t.duracion, 0);
  return aviso_('anuncio', {
    titulo: `${ritual.nombre}, ${fechaLarga(sesion)}`,
    parrafos: [
      `La facilita ${facilita}.`,
      `Temas (${minutos} min)<br>` +
        vinetas_(temas.map((t) => `«${t.titulo}» · ${responsableDe_(t)} · ${t.duracion} min`)),
      '<b>Deja tus dudas en el hilo de cada tema antes de la sesión.</b>',
    ],
    botones: [secundario_(botonActa_(ritual))],
  });
}

// Mensaje de un tema en su propio hilo.
function mensajeTemaAnunciado(tema) {
  const widgets = [
    {
      decoratedText: {
        topLabel: `${tema.id} · ${tema.duracion} min · ${tema.tipo}`,
        text: `<b>${tema.titulo}</b>`,
        bottomLabel: `responsable: ${responsableDe_(tema)}`,
        wrapText: true,
      },
    },
  ];
  if (tema.contexto) widgets.push({ textParagraph: { text: `<b>Contexto</b><br>${tema.contexto}` } });
  widgets.push({ textParagraph: { text: `<b>Antes de la sesión</b><br>${antesDeLaSesion(tema.tipo)}` } });
  if (tema.enlace) widgets.push(botones_([secundario_({ text: 'Abrir enlace', onClick: { openLink: { url: tema.enlace } } })]));
  return { text: '', fallbackText: `${tema.id} · ${tema.titulo}`, cardsV2: tarjeta_(`tema-${tema.id}`, widgets) };
}

// Sesión sin temas preparados, por decisión del organizador.
function mensajeSesionAbierta(ritual, sesion, facilita) {
  return aviso_('anuncio-abierta', {
    titulo: `${ritual.nombre}, ${fechaLarga(sesion)}: sesión abierta`,
    parrafos: [
      `Esta semana no hay temas preparados. La facilita ${facilita}.`,
      'Si quieres comentar algo, tráelo y lo vemos entre todos.',
    ],
    botones: [secundario_(botonActa_(ritual))],
  });
}

// Cancelación de la sesión. conTemas: si había temas seleccionados, pasan con
// preferencia a la siguiente.
function mensajeCancelacion(ritual, sesion, conTemas) {
  return aviso_('cancelacion', {
    titulo: `Se cancela la ${ritual.nombre} del ${fechaLarga(sesion)}`,
    parrafos: conTemas ? ['Los temas seleccionados vuelven al backlog con preferencia para la próxima sesión.'] : [],
  });
}

// Aviso al organizador cuando la sesión desaparece del calendario antes del anuncio.
// temas: [{ id, titulo }] de los temas seleccionados.
function mensajeTemasAplazados(ritual, sesion, temas) {
  return aviso_('aplazados', {
    titulo: `La ${ritual.nombre} del ${fechaLarga(sesion)} ya no está en el calendario`,
    parrafos: [
      'Los temas seleccionados vuelven al backlog con preferencia para la próxima sesión:<br>' +
        vinetas_(temas.map((t) => (t.titulo ? `«${t.titulo}» (${t.id})` : t.id))),
    ],
  });
}

function mayuscula_(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
