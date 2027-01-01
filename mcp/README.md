# Matchply MCP

Cliente MCP de la API de agente. No abre Postgres: cada herramienta llama a `/api/v1/agent` con el token de la cuenta.

Variables:

- `MATCHPLY_API_TOKEN` (obligatoria). Si falta, el proceso sale con código 1.
- `MATCHPLY_API_BASE` (opcional, por defecto `https://matchply.com`, sin barra final).

Arranque stdio:

```bash
npm run mcp:build
MATCHPLY_API_TOKEN=... node mcp/dist/index.js
```

`MATCHPLY_MCP_TRANSPORT=http` escucha solo en `127.0.0.1` y `MATCHPLY_MCP_PORT` (8787). No lo publiques.

### Currículums y seguimiento

- `matchply_for_you` acepta `{}` y resume [Para ti](../docs/para-ti.md). Requiere `applications:read`, `cv:read` y `profile:read`. Devuelve recuentos, hasta tres competencias por revisar y hasta cinco combinaciones de versión y canal. Un recuento nulo indica que falta evidencia. La consulta es de solo lectura y no pone búsquedas en cola.
- `matchply_export_cv_pdf` usa `cv:read`. Devuelve el identificador de exportación, el tamaño, el recuento de páginas y los saltos. Con `{"id":"<cv-id>","savePath":"~/Downloads/CV.pdf"}` guarda el PDF en el equipo que ejecuta MCP. La carpeta debe existir y el archivo se crea de forma exclusiva.
- `matchply_create_cv` y `matchply_update_cv` aceptan `includeLayout: true` para incluir la paginación en la respuesta.
- `matchply_delete_cv` usa `cv:write`. El borrado protege el CV base y los CVs que se están generando.
- `matchply_application_command` usa `applications:write`. Para `schedule`, `postpone` y `complete`, pasa el `followupVersion` de la candidatura como `version`. Puedes asociar un PDF exportado con `{"id":"<candidatura-id>","action":"sent","exportId":"<export-id>"}`. Reutiliza el mismo UUID en `commandId` al reintentar un envío con los mismos datos.
- `matchply_get_application_timeline` usa `applications:read` y devuelve hasta 20 eventos por página, empezando en `page: 0`.

Ejemplo de `matchply_create_view`:

```json
{
  "entity": "applications",
  "name": "Matching Hoy",
  "config": {
    "columns": ["score", "title", "company", "status", "createdAt", "updatedAt"],
    "filters": {
      "status": "interested",
      "cv": "all",
      "date": "custom",
      "startDate": "2026-10-31",
      "endDate": "2026-10-31",
      "followup": "all",
      "excludedStatuses": [],
      "columnFilters": [{ "column": "platform", "operator": "equals", "value": "linkedin" }]
    },
    "sort": { "key": "updatedAt", "direction": "desc" },
    "pageSize": 25,
    "grouping": null,
    "columnWidths": {},
    "actionsIndex": null
  }
}
```
