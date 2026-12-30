# Compartir archivos

Página web sencilla para subir, descargar y eliminar archivos compartidos con tus compañeros.
No tiene dependencias externas: solo necesita Node.js 18 o superior.

## Características

- Subir archivos arrastrándolos a la página o haciendo clic para elegirlos (varios a la vez).
- Barra de progreso por archivo.
- Descargar y eliminar archivos.
- Búsqueda por nombre.
- Contraseña compartida opcional.
- Límite de tamaño por archivo configurable.

## Uso

```bash
cd compartir-archivos
npm start
```

Luego abre `http://localhost:3000` en el navegador.

Para que tus compañeros entren desde su equipo en la misma red, usa la IP de tu equipo, por ejemplo `http://192.168.1.20:3000`.

### Opciones (variables de entorno)

| Variable | Por defecto | Descripción |
|----------|-------------|-------------|
| `PORT`   | `3000`      | Puerto del servidor |
| `HOST`   | `0.0.0.0`   | Dirección de escucha (`127.0.0.1` solo deja acceso desde tu equipo) |
| `CLAVE`  | (vacía)     | Contraseña compartida. Si está vacía, la página no pide acceso |
| `MAX_MB` | `500`       | Tamaño máximo por archivo, en MB |

Ejemplo con contraseña y puerto propio:

```bash
CLAVE="cambia-esta-clave" PORT=8080 npm start
```

## Dónde se guardan los archivos

Todos los archivos se guardan en la carpeta `subidas/` dentro del proyecto. Para hacer copias de seguridad, basta con copiar esa carpeta.

## Notas de seguridad

- La contraseña viaja sin cifrar (HTTP). Úsala solo en una red de confianza, como la red de la oficina o tu red doméstica.
- Si necesitas acceso desde Internet, colócala detrás de un proxy con HTTPS (por ejemplo Nginx o Caddy) o usa un servicio de almacenamiento compartido.
- No hay cuentas de usuario: todos los que tienen la contraseña pueden ver, descargar y eliminar cualquier archivo.

## Versión en Internet (GitHub Pages + Supabase)

Enlace: https://miguea292-sketch.github.io/pagina-web-para-compartir-archivos/

- `docs/index.html`: la página, publicada con GitHub Pages.
- `supabase/functions/compartir-archivos`: la API. Comprueba la contraseña y firma los enlaces de subida y descarga.
- `supabase/migrations`: el espacio privado para archivos y el registro de intentos fallidos.

Puesta en marcha:

1. En la tabla `compartir_config` de Supabase, guarda la sal y el hash PBKDF2 de la contraseña (nunca la contraseña).
2. En GitHub, **Settings > Pages**, elige la rama `main` y la carpeta `/docs`.

Límite: 50 MB por archivo. Al cambiar la contraseña se cierran todas las sesiones abiertas.

## Alternativa: Render

1. Sube este repositorio a GitHub (ya está hecho).
2. En https://render.com, crea un servicio con **New > Blueprint** y elige este repositorio. Render leerá `render.yaml`.
3. En el panel del servicio, define la variable `CLAVE` con la contraseña que compartirás con tu equipo.
4. Render te dará una dirección `https://...onrender.com`. Esa es la dirección que compartes con tus compañeros.

Notas:
- Los discos persistentes de Render requieren un plan de pago. Sin disco, los archivos se pierden al reiniciar el servicio.
- En producción el servidor no arranca si `CLAVE` no está definida.
- Render ofrece HTTPS automáticamente.

También incluye un `Dockerfile` por si prefieres otro servicio de contenedores (Railway, Fly.io, un VPS propio). Guarda los archivos en `/data`, así que monta un volumen ahí.
