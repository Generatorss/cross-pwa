/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = new Collection({
    name: "change_log",
    type: "base",
    listRule:   '@request.auth.id != ""',
    viewRule:   '@request.auth.id != ""',
    createRule: '@request.auth.id != ""',
    updateRule: null,
    deleteRule: '@request.auth.role = "admin"',
    fields: [
      { name: "entity",    type: "text",   required: true,  min: 1, max: 64 },
      { name: "entity_id", type: "text",   required: true,  min: 1, max: 15 },
      { name: "op",        type: "select", required: true,  maxSelect: 1,
        values: ["create", "update", "delete"] },
      { name: "before",    type: "json",   required: false, maxSize: 2000000 },
      { name: "after",     type: "json",   required: false, maxSize: 2000000 },
      { name: "user_id",   type: "text",   required: false, max: 15 },
      { name: "device_id", type: "text",   required: false, max: 64 },
      { name: "comment",   type: "text",   required: false, max: 512 },
    ],
    indexes: [
      "CREATE INDEX idx_change_log_entity  ON change_log (entity, entity_id)",
      "CREATE INDEX idx_change_log_user    ON change_log (user_id)",
    ],
  });
  app.save(collection);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("change_log"));
});
