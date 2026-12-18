/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  try {
    const existing = app.findCollectionByNameOrId("settings")
    if (existing) app.delete(existing)
  } catch (_) {}

  const collection = new Collection({
    name: "settings",
    type: "base",
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.role = "admin" || @request.auth.role = "editor"',
    updateRule: '@request.auth.role = "admin" || @request.auth.role = "editor"',
    deleteRule: '@request.auth.role = "admin"',
    fields: [
      { name: "key",     type: "text", required: true,  min: 1, max: 128 },
      { name: "value",   type: "text", required: false, max: 10000 },
      { name: "updated", type: "text", required: false, max: 64 },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_settings_key ON settings (key)",
    ],
  });
  app.save(collection);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("settings")); } catch (_) {}
});
