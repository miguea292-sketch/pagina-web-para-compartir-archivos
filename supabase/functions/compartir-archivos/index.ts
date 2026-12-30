// API de "Compartir archivos". Autenticación propia: contraseña compartida
// (solo se guarda su hash, en compartir_config) y sesión firmada en x-sesion.
// Los archivos viajan directo a Storage con enlaces firmados de corta duración.
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "compartir-archivos";
const MAX_BYTES = 50 * 1024 * 1024;
const DIAS_SESION = 30;
const MAX_INTENTOS = 10; // por IP cada 15 minutos
const MAX_INTENTOS_TOTAL = 100; // entre todas las IP, por si el atacante las va rotando

const LLAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
const db = createClient(Deno.env.get("SUPABASE_URL")!, LLAVE, {
  auth: { persistSession: false },
});
const almacen = db.storage.from(BUCKET);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-sesion",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const json = (codigo: number, datos: unknown) =>
  new Response(JSON.stringify(datos), {
    status: codigo,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const enc = new TextEncoder();
const aHex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

// La firma depende de la contraseña: al cambiarla se cierran todas las sesiones.
async function firmar(texto: string, huella: string) {
  const k = await crypto.subtle.importKey(
    "raw", enc.encode(LLAVE + "\n" + huella), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return aHex(await crypto.subtle.sign("HMAC", k, enc.encode(texto)));
}

function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function derivar(clave: string, sal: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(clave), "PBKDF2", false, ["deriveBits"]);
  const salt = Uint8Array.from(sal.match(/../g)!, (h) => parseInt(h, 16));
  return aHex(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 }, k, 256,
  ));
}

type Config = { clave_sal: string; clave_hash: string };

async function sesionValida(req: Request, cfg: Config) {
  const [vence, firma] = (req.headers.get("x-sesion") ?? "").split(".");
  if (!vence || !firma || !(Number(vence) > Date.now())) return false;
  return iguales(firma, await firmar("sesion:" + vence, cfg.clave_hash));
}

// Storage no admite tildes ni ñ en las rutas: el nombre se guarda en base64url.
const codificar = (s: string) =>
  btoa(String.fromCharCode(...enc.encode(s)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decodificar = (s: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
  );
const ID_VALIDO = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]+$/;
const nombreDe = (id: string) => decodificar(id.slice(37));

async function login(req: Request, cfg: Config) {
  const ip = (req.headers.get("x-forwarded-for") ?? "?").split(",")[0].trim();
  const desde = new Date(Date.now() - 15 * 60_000).toISOString();
  const contar = () =>
    db.from("compartir_intentos").select("id", { count: "exact", head: true }).gte("fecha", desde);
  const [propios, todos] = await Promise.all([contar().eq("ip", ip), contar()]);
  if (propios.error || todos.error) throw propios.error ?? todos.error;
  if ((propios.count ?? 0) >= MAX_INTENTOS || (todos.count ?? 0) >= MAX_INTENTOS_TOTAL) {
    return json(429, { error: "Demasiados intentos. Espera 15 minutos." });
  }
  const { clave } = await req.json().catch(() => ({}));
  if (!iguales(await derivar(String(clave ?? "").trim().slice(0, 200), cfg.clave_sal), cfg.clave_hash)) {
    await db.from("compartir_intentos").delete().lt("fecha", desde);
    await db.from("compartir_intentos").insert({ ip });
    return json(401, { error: "Contraseña incorrecta" });
  }
  const vence = String(Date.now() + DIAS_SESION * 86_400_000);
  return json(200, { sesion: vence + "." + await firmar("sesion:" + vence, cfg.clave_hash) });
}

async function listar() {
  const archivos = [];
  for (let offset = 0;; offset += 1000) {
    const { data, error } = await almacen.list("", { limit: 1000, offset });
    if (error) throw error;
    for (const o of data) {
      if (!ID_VALIDO.test(o.name)) continue;
      archivos.push({
        id: o.name, nombre: nombreDe(o.name), tamano: o.metadata?.size ?? 0, fecha: o.created_at,
      });
    }
    if (data.length < 1000) break;
  }
  archivos.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  return json(200, archivos);
}

async function subir(req: Request) {
  const { nombre, tamano } = await req.json().catch(() => ({}));
  if (Number(tamano) > MAX_BYTES) return json(413, { error: "El archivo supera el límite de 50 MB" });
  const limpio = [...String(nombre ?? "").replace(/[\x00-\x1f<>:"/\\|?*]/g, "_").trim()]
    .slice(-150).join("") || "archivo";
  const { data, error } = await almacen.createSignedUploadUrl(
    crypto.randomUUID() + "." + codificar(limpio),
  );
  if (error) throw error;
  return json(200, { url: data.signedUrl });
}

async function descargar(id: string) {
  const { data, error } = await almacen.createSignedUrl(id, 300, { download: nombreDe(id) });
  if (error) return json(404, { error: "Archivo no encontrado" });
  return json(200, { url: data.signedUrl });
}

async function borrar(id: string) {
  const { data, error } = await almacen.remove([id]);
  if (error) throw error;
  return data.length ? json(200, { ok: true }) : json(404, { error: "Archivo no encontrado" });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const url = new URL(req.url);
    const accion = req.method + " " + url.pathname.split("/").pop();
    const { data: cfg, error } = await db.from("compartir_config")
      .select("clave_sal, clave_hash").maybeSingle();
    if (error) throw error;
    if (!cfg) return json(503, { error: "Falta configurar la contraseña" });
    if (accion === "POST login") return await login(req, cfg);
    if (!await sesionValida(req, cfg)) return json(401, { error: "Se requiere contraseña" });
    if (accion === "GET archivos") return await listar();
    if (accion === "POST subir") return await subir(req);
    const id = url.searchParams.get("id") ?? "";
    if (accion === "GET descargar" || accion === "DELETE archivos") {
      if (!ID_VALIDO.test(id)) return json(400, { error: "Archivo no válido" });
      return accion === "GET descargar" ? await descargar(id) : await borrar(id);
    }
    return json(404, { error: "Ruta no encontrada" });
  } catch (e) {
    console.error(e);
    return json(500, { error: "Error en el servidor" });
  }
});
