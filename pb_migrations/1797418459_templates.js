/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  try {
    const existing = app.findCollectionByNameOrId("templates")
    if (existing) app.delete(existing)
  } catch (_) {}

  const collection = new Collection({
    name: "templates",
    type: "base",
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.role = "admin" || @request.auth.role = "editor"',
    updateRule: '@request.auth.role = "admin" || @request.auth.role = "editor"',
    deleteRule: '@request.auth.role = "admin"',
    fields: [
      { name: "name",       type: "text",   required: true,  max: 128 },
      { name: "type",       type: "select", required: true,  maxSelect: 1,
        values: ["journal_page", "cover", "schedule"] },
      { name: "file",       type: "file",   required: true,  maxSelect: 1,
        maxSize: 10485760,
        mimeTypes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] },
      { name: "is_default", type: "bool",   required: false },
      { name: "updated",    type: "text",   required: false, max: 64 },
    ],
    indexes: [
      "CREATE INDEX idx_templates_type ON templates (type)",
    ],
  });
  app.save(collection);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("templates")); } catch (_) {}
});
