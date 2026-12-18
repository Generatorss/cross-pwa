/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // Удаляем старую коллекцию (старые данные не жалко)
  try {
    const old = app.findCollectionByNameOrId("cross_connections")
    if (old) app.delete(old)
  } catch (_) { /* не было — ок */ }

  const collection = new Collection({
    name: "cross_connections",
    type: "base",
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.id != ""',
    updateRule: '@request.auth.id != ""',
    deleteRule: '@request.auth.role = "admin"',
    fields: [
      { name: "from_pair",    type: "text",   required: true,  min: 1, max: 15 },
      { name: "wire",         type: "select", required: true,  maxSelect: 1, values: ["A","B"] },
      { name: "to_pair",      type: "text",   required: false, max: 15 },
      { name: "to_equipment", type: "text",   required: false, max: 15 },
      { name: "to_cable",     type: "text",   required: false, max: 15 },
      { name: "line_name",    type: "text",   required: false, max: 15 },
      { name: "fault",        type: "text",   required: false, max: 15 },
      { name: "note",         type: "text",   required: false, max: 2000 },
      { name: "updated",      type: "text",   required: false, max: 64 },
    ],
    indexes: [
      "CREATE INDEX idx_cc_from_pair ON cross_connections (from_pair)",
      "CREATE UNIQUE INDEX idx_cc_from_wire ON cross_connections (from_pair, wire)",
    ],
  });
  app.save(collection);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("cross_connections")); } catch (_) {}
});
