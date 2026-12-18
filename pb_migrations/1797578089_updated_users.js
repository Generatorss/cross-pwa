/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "listRule": "@request.auth.role = \"admin\"",
    "updateRule": "@request.auth.role = 'admin'",
    "viewRule": "@request.auth.role = \"admin\""
  }, collection)

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "listRule": null,
    "updateRule": "@request.auth.role = 'admin' || (@request.auth.id = id && @request.body.role:changed = false)",
    "viewRule": "id = @request.auth.id"
  }, collection)

  return app.save(collection)
})
