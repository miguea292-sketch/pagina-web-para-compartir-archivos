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
