// Servidor para compartir archivos entre compañeros.
// Sin dependencias externas: solo módulos integrados de Node.js (>= 18).
//
// Variables de entorno opcionales:
//   PORT     Puerto (por defecto 3000)
//   HOST     Dirección de escucha (por defecto 0.0.0.0, accesible en la red local)
//   CLAVE    Contraseña compartida. Si no se define, la página no pide acceso.
//   MAX_MB   Tamaño máximo por archivo en MB (por defecto 500)
//   DATA_DIR Carpeta donde se guardan los archivos (por defecto ./subidas)
//   NODE_ENV Si es "production", exige que CLAVE esté definida

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline, Transform } = require('stream');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const CLAVE = process.env.CLAVE || '';
const MAX_MB = Number(process.env.MAX_MB) || 500;
const MAX_BYTES = MAX_MB * 1024 * 1024;

// DATA_DIR permite guardar los archivos en un disco persistente (por ejemplo en Render).
const DIR_SUBIDAS = process.env.DATA_DIR || path.join(__dirname, 'subidas');

if (process.env.NODE_ENV === 'production' && !CLAVE) {
  console.error('En producción es obligatorio definir la variable CLAVE. Servidor detenido.');
  process.exit(1);
}
const DIR_PUBLIC = path.join(__dirname, 'public');
const TOKEN = CLAVE ? crypto.createHash('sha256').update(CLAVE).digest('hex') : '';

fs.mkdirSync(DIR_SUBIDAS, { recursive: true });

// ---------- utilidades ----------

function responderJson(res, codigo, datos) {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(datos));
}

function leerCookies(req) {
  const salida = {};
  (req.headers.cookie || '').split(';').forEach((par) => {
    const i = par.indexOf('=');
    if (i > 0) salida[par.slice(0, i).trim()] = decodeURIComponent(par.slice(i + 1).trim());
  });
  return salida;
}

function estaAutorizado(req) {
  if (!TOKEN) return true;
  const cookie = leerCookies(req).sesion || '';
  return cookie.length === TOKEN.length &&
    crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(TOKEN));
}

// Evita rutas como ../ y caracteres no válidos en nombres de archivo.
function limpiarNombre(nombre) {
  let limpio = path.basename(String(nombre || ''))
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
    .trim();
  if (!limpio || limpio === '.' || limpio === '..') limpio = 'archivo';
  return limpio.slice(0, 200);
}

// Devuelve una ruta dentro de la carpeta de subidas, o null si no es válida.
function rutaDeArchivo(nombre) {
  const ruta = path.join(DIR_SUBIDAS, path.basename(nombre));
  return path.dirname(ruta) === DIR_SUBIDAS ? ruta : null;
}

// Si ya existe "informe.pdf", devuelve "informe (2).pdf", etc.
function nombreLibre(nombre) {
  const ext = path.extname(nombre);
  const base = nombre.slice(0, nombre.length - ext.length);
  let candidato = nombre;
  let n = 2;
  while (fs.existsSync(path.join(DIR_SUBIDAS, candidato))) {
    candidato = `${base} (${n})${ext}`;
    n++;
  }
  return candidato;
}

function leerCuerpoJson(req, callback) {
  let datos = '';
  req.on('data', (c) => {
    datos += c;
    if (datos.length > 10_000) req.destroy();
  });
  req.on('end', () => {
    try { callback(null, JSON.parse(datos || '{}')); }
    catch (e) { callback(e); }
  });
}

// ---------- handlers de la API ----------

function listarArchivos(res) {
  const archivos = fs.readdirSync(DIR_SUBIDAS)
    .map((nombre) => ({ nombre, st: fs.statSync(path.join(DIR_SUBIDAS, nombre)) }))
    .filter((a) => a.st.isFile())
    .map((a) => ({ nombre: a.nombre, tamano: a.st.size, fecha: a.st.mtime.toISOString() }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  responderJson(res, 200, archivos);
}

function subirArchivo(req, res) {
  let nombreRecibido = '';
  try { nombreRecibido = decodeURIComponent(req.headers['x-nombre'] || ''); } catch (_) {}
  const nombre = nombreLibre(limpiarNombre(nombreRecibido));
  const ruta = rutaDeArchivo(nombre);

  const declarado = Number(req.headers['content-length'] || 0);
  if (declarado > MAX_BYTES) {
    req.resume();
    return responderJson(res, 413, { error: `El archivo supera el límite de ${MAX_MB} MB` });
  }

  let total = 0;
  const contador = new Transform({
    transform(chunk, _enc, cb) {
      total += chunk.length;
      if (total > MAX_BYTES) return cb(new Error('LIMITE'));
      cb(null, chunk);
    },
  });

  pipeline(req, contador, fs.createWriteStream(ruta, { flags: 'wx' }), (err) => {
    if (err) {
      fs.rm(ruta, { force: true }, () => {});
      if (err.message === 'LIMITE') {
        return responderJson(res, 413, { error: `El archivo supera el límite de ${MAX_MB} MB` });
      }
      console.error('Error al guardar:', err);
      return responderJson(res, 500, { error: 'No se pudo guardar el archivo' });
    }
    responderJson(res, 201, { nombre, tamano: total });
  });
}

function descargarArchivo(res, nombreSolicitado) {
  const ruta = rutaDeArchivo(nombreSolicitado);
  if (!ruta || !fs.existsSync(ruta) || !fs.statSync(ruta).isFile()) {
    return responderJson(res, 404, { error: 'Archivo no encontrado' });
  }
  const nombre = path.basename(ruta);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': fs.statSync(ruta).size,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(ruta).pipe(res);
}

function borrarArchivo(res, nombreSolicitado) {
  const ruta = rutaDeArchivo(nombreSolicitado);
  if (!ruta || !fs.existsSync(ruta)) {
    return responderJson(res, 404, { error: 'Archivo no encontrado' });
  }
  fs.unlinkSync(ruta);
  responderJson(res, 200, { ok: true });
}

// ---------- servidor ----------

function servirEstatico(pathname, res) {
  const ruta = path.join(DIR_PUBLIC, pathname === '/' ? 'index.html' : path.normalize(pathname));
  if (!ruta.startsWith(DIR_PUBLIC) || !fs.existsSync(ruta) || !fs.statSync(ruta).isFile()) {
    res.writeHead(404);
    return res.end('No encontrado');
  }
  const tipo = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  res.writeHead(200, {
    'Content-Type': tipo[path.extname(ruta)] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
  });
  fs.createReadStream(ruta).pipe(res);
}

const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const ruta = url.pathname;

  // Rutas públicas de la API
  if (ruta === '/api/estado' && req.method === 'GET') {
    return responderJson(res, 200, { requiereClave: !!TOKEN, autorizado: estaAutorizado(req), maxMb: MAX_MB });
  }

  if (ruta === '/api/login' && req.method === 'POST') {
    if (!TOKEN) return responderJson(res, 200, { ok: true });
    return leerCuerpoJson(req, (err, datos) => {
      if (err) return responderJson(res, 400, { error: 'Solicitud no válida' });
      const hashIntento = crypto.createHash('sha256').update(String(datos.clave || '')).digest('hex');
      if (hashIntento !== TOKEN) return responderJson(res, 401, { error: 'Contraseña incorrecta' });
      res.setHeader('Set-Cookie', `sesion=${TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`);
      responderJson(res, 200, { ok: true });
    });
  }

  // Resto de la API: requiere sesión si hay CLAVE
  if (ruta.startsWith('/api/')) {
    if (!estaAutorizado(req)) return responderJson(res, 401, { error: 'Se requiere contraseña' });

    if (ruta === '/api/archivos' && req.method === 'GET') return listarArchivos(res);
    if (ruta === '/api/subir' && req.method === 'POST') return subirArchivo(req, res);

    const coincide = ruta.match(/^\/api\/archivos\/(.+)$/);
    if (coincide) {
      const nombre = decodeURIComponent(coincide[1]);
      if (req.method === 'GET') return descargarArchivo(res, nombre);
      if (req.method === 'DELETE') return borrarArchivo(res, nombre);
    }
    return responderJson(res, 404, { error: 'Ruta no encontrada' });
  }

  if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
  return servirEstatico(ruta, res);
});

servidor.listen(PORT, HOST, () => {
  console.log(`Compartir archivos en http://localhost:${PORT}`);
  console.log(`Carpeta de archivos: ${DIR_SUBIDAS}`);
  console.log(CLAVE ? 'Contraseña: activada' : 'Contraseña: desactivada (define CLAVE para protegerla)');
  console.log(`Límite por archivo: ${MAX_MB} MB`);
});
