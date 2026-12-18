/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("cables")
  if (!collection) throw new Error("cables not found")
  try { collection.fields.add(new TextField({ name: "from_cabinet", required: false, max: 15 })) } catch (_) {}
  try { collection.fields.add(new TextField({ name: "to_cabinet", required: false, max: 15 })) } catch (_) {}
  app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("cables")
  if (!collection) return
  try { collection.fields.removeByName("from_cabinet") } catch (_) {}
  try { collection.fields.removeByName("to_cabinet") } catch (_) {}
  app.save(collection)
})
