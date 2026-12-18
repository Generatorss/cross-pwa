/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("change_log")
  if (!collection) throw new Error("change_log not found")

  collection.fields.add(new TextField({
    name: "user_email",
    required: false,
    max: 256,
  }))

  app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("change_log")
  if (!collection) return
  collection.fields.removeByName("user_email")
  app.save(collection)
})
