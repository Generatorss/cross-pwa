/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // Удаляем старую коллекцию cores (данные старые, не жалко)
  try {
    const old = app.findCollectionByNameOrId("cores")
    if (old) app.delete(old)
  } catch (_) { /* не было — ок */ }

  const collection = new Collection({
    name: "cores",
    type: "base",
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id != ""',
    deleteRule: '@request.auth.role = "admin"',
    fields: [
      { name: "cable",       type: "text",   required: true,  min: 1, max: 15 },
      { name: "core_number", type: "number", required: true },
      { name: "from_pair",   type: "text",   required: false, max: 15 },
      { name: "to_pair",     type: "text",   required: false, max: 15 },
      { name: "updated",     type: "text",   required: false, max: 64 },
    ],
    indexes: [
      "CREATE INDEX idx_cores_cable ON cores (cable)",
      "CREATE UNIQUE INDEX idx_cores_cable_core ON cores (cable, core_number)",
    ],
  });
  app.save(collection);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("cores")); } catch (_) {}
});
