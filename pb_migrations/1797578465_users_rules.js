/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const c = app.findCollectionByNameOrId("users")
  if (!c) throw new Error("users not found")

  c.listRule = '@request.auth.role = "admin"'
  c.viewRule = '@request.auth.role = "admin" || id = @request.auth.id'
  c.createRule = '@request.auth.role = "admin"'
  c.updateRule = '(@request.auth.role = "admin" && id != @request.auth.id) || (@request.auth.id = id && @request.body.role:changed = false)'
  c.deleteRule = '@request.auth.role = "admin"'

  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("users")
  if (!c) return

  c.listRule = 'id = @request.auth.id'
  c.viewRule = 'id = @request.auth.id'
  c.createRule = ''
  c.updateRule = 'id = @request.auth.id'
  c.deleteRule = 'id = @request.auth.id'

  app.save(c)
})