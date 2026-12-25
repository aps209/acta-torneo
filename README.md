# Acta de torneo

Acta de baloncesto para tablets (iPad y Android): pista táctil, faltas, tiros libres, cambios, tiempos muertos, historial de partidos y acta final en PDF.

Es una web estática: HTML, CSS y JavaScript. No tiene servidor, base de datos, cuentas ni paso de compilación. Los partidos se guardan solo en cada dispositivo.

## Publicarla

Tiene que servirse por **https**; sin eso no se puede instalar ni usar sin conexión.

**Coolify (Docker), como aplicación desde Git:**

El repositorio incluye un `Dockerfile` que sirve la web con nginx en el puerto 80.

| Ajuste | Valor |
|---|---|
| Tipo de recurso | Application → repositorio Git (público o con GitHub App) |
| Rama | `main` |
| Build Pack | `Dockerfile` |
| Base Directory | `/` |
| Dockerfile Location | `/Dockerfile` |
| Ports Exposes | `80` |
| Dominio | el que se quiera, con `https://` (Coolify gestiona el certificado) |
| Variables de entorno | ninguna |

Con el despliegue automático activado, cada push a la rama vuelve a construir y publicar la web. La configuración de nginx está en `nginx.conf`.

**Cloudflare Pages o Vercel, conectando este repositorio:**

| Ajuste | Valor |
|---|---|
| Framework | Ninguno (`None` / `Other`) |
| Comando de compilación | vacío |
| Carpeta de salida | la raíz del repositorio (`/` o `.`) |
| Variables de entorno | ninguna |

También vale cualquier otro alojamiento de archivos estáticos: basta con subir la carpeta tal cual.

## Instalarla en las tablets

1. Abrir la dirección con wifi: en **Safari** si es iPad, en **Chrome** si es Android.
2. iPad: Compartir → Añadir a pantalla de inicio. Android: menú ⋮ → Instalar aplicación.
3. Abrirla una vez **desde el icono** con wifi. A partir de ahí funciona sin conexión.

Conviene usar siempre el icono y no el navegador, porque en iPad pueden guardar los partidos por separado.

## Al cambiar algo

- Subir el número de `VERSION` en `sw.js`. Si no, las tablets siguen con la versión anterior.
- Si se añade un archivo, incluirlo en la lista `ARCHIVOS` de `sw.js`.
- Las tablets se actualizan al cerrar la aplicación y volver a abrirla con internet.
- El botón de demo se quita con `PRUEBAS = false` en `js/app.js`.

## Probarla en el ordenador

```
python3 -m http.server 8000
```

y abrir `http://localhost:8000`.

O con Docker, igual que en el servidor:

```
docker build -t acta-torneo .
docker run --rm -p 8000:80 acta-torneo
```

## Archivos

- `js/app.js`: partido, reglas y pantallas
- `js/registro.js`: lista de jugadas, para corregir y borrar
- `js/copias.js`: historial, copias de seguridad y arranque
- `js/pdf.js`: acta en PDF
- `sw.js`: funcionamiento sin conexión
- `css/noche.css`: modo noche (botón 🌙; si no se elige, sigue al modo oscuro del sistema)
- `Dockerfile` y `nginx.conf`: contenedor para Coolify u otro servidor con Docker

Incluye [jsPDF](https://github.com/parallax/jsPDF) y [jsPDF-AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable) (licencia MIT, en `vendor/`) y la fuente Bebas Neue (licencia OFL, en `fonts/OFL.txt`).
