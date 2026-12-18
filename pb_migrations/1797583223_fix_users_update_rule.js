/// <reference path="../pb_data/types.d.ts" />

/**
 * Закрывает повышение прав через users.updateRule (PROJECT-REMARKS, п. 7).
 * Администратор может менять других пользователей, включая роль.
 * Собственную запись пользователь может менять только без изменения роли.
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users) throw new Error("users not found");
  users.updateRule = "(@request.auth.role = 'admin' && id != @request.auth.id) || (@request.auth.id = id && @request.body.role:changed = false)";
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users) return;
  // Возврат к правилу, действовавшему до этой миграции.
  users.updateRule = "@request.auth.role = 'admin' || id = @request.auth.id";
  app.save(users);
});
