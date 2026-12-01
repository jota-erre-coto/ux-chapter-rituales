const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cargar } = require('./cargar');

const SRC = path.join(__dirname, '..', 'src');
const archivosSrc = () => fs.readdirSync(SRC).filter((f) => f.endsWith('.js')).sort();

test('el script carga en el orden alfabético que usa Apps Script', () => {
  cargar(...archivosSrc());
});

// Nombres declarados en el ámbito global: function, const, let y var sin sangría.
function declaraciones(archivo, texto) {
  const nombres = [];
  const patron = /^(?:async\s+)?(?:function\s*\*?\s*|(?:const|let|var)\s+)([A-Za-z_$][\w$]*)/gm;
  for (const m of texto.matchAll(patron)) nombres.push({ nombre: m[1], archivo });
  return nombres;
}

function repetidos(fuentes) {
  const vistos = new Map();
  for (const [archivo, texto] of Object.entries(fuentes)) {
    for (const d of declaraciones(archivo, texto)) {
      vistos.set(d.nombre, (vistos.get(d.nombre) || []).concat(d.archivo));
    }
  }
  return [...vistos].filter(([, archivos]) => archivos.length > 1).map(([nombre, archivos]) => `${nombre} (${archivos.join(', ')})`);
}

test('el detector de nombres repetidos encuentra function, const y let duplicados', () => {
  const lista = repetidos({
    'a.js': 'function uno() {}\nconst DOS = 1;\nlet tres = 0;\n',
    'b.js': 'function uno() {}\nconst DOS = 2;\nlet tres = 5;\nfunction otra() {}\n',
  });
  assert.equal(lista.length, 3);
  assert.deepEqual(repetidos({ 'a.js': 'function uno() {\n  const x = 1;\n}\n', 'b.js': 'function dos() {\n  const x = 2;\n}\n' }), []);
});

test('ningún function, const o let del ámbito global se declara dos veces entre todos los archivos de src', () => {
  const fuentes = {};
  for (const archivo of archivosSrc()) fuentes[archivo] = fs.readFileSync(path.join(SRC, archivo), 'utf8');
  assert.deepEqual(repetidos(fuentes), [], 'En Apps Script la última declaración pisa a la anterior sin avisar');
});
