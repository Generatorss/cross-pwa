/// <reference path="../pb_data/types.d.ts" />

/**
 * Align server-side permissions with the role matrix in the formal specification:
 * - structure and dictionaries: admin only for create/update;
 * - operational records: editor + admin for create/update;
 * - all deletes: admin only;
 * - viewers: read only.
 *
 * User role changes are admin-only. A user may update their own profile only
 * while leaving the role field unchanged.
 */
migrate((app) => {
  const adminOnly = [
    "objects", "cabinets", "racks", "boxes", "plints", "pairs",
    "cables", "cores", "fault_types",
  ];
  const operational = [
    "cross_connections", "local_equipment", "lines", "faults",
  ];
  const readRule = "@request.auth.id != ''";
  const adminRule = "@request.auth.role = 'admin'";
  const editorRule = "@request.auth.role = 'editor' || @request.auth.role = 'admin'";

  for (const name of adminOnly) {
    const collection = app.findCollectionByNameOrId(name);
    collection.listRule = readRule;
    collection.viewRule = readRule;
    collection.createRule = adminRule;
    collection.updateRule = adminRule;
    collection.deleteRule = adminRule;
    app.save(collection);
  }

  for (const name of operational) {
    const collection = app.findCollectionByNameOrId(name);
    collection.listRule = readRule;
    collection.viewRule = readRule;
    collection.createRule = editorRule;
    collection.updateRule = editorRule;
    collection.deleteRule = adminRule;
    app.save(collection);
  }

  const users = app.findCollectionByNameOrId("users");
  users.createRule = adminRule;
  users.updateRule = "@request.auth.role = 'admin' || (@request.auth.id = id && @request.body.role:changed = false)";
  users.deleteRule = adminRule;
  app.save(users);
}, (app) => {
  // Restore the permissions used by the previous migrations.
  const names = [
    "objects", "cabinets", "racks", "boxes", "plints", "pairs",
    "cables", "cores", "cross_connections", "local_equipment",
    "lines", "fault_types", "faults",
  ];
  const readRule = "@request.auth.id != ''";
  const editorRule = "@request.auth.role = 'editor' || @request.auth.role = 'admin'";
  for (const name of names) {
    const collection = app.findCollectionByNameOrId(name);
    collection.listRule = readRule;
    collection.viewRule = readRule;
    collection.createRule = editorRule;
    collection.updateRule = editorRule;
    collection.deleteRule = "@request.auth.role = 'admin'";
    app.save(collection);
  }
  const users = app.findCollectionByNameOrId("users");
  // Keep account and role administration restricted even during rollback.
  const adminRule = "@request.auth.role = 'admin'";
  users.createRule = adminRule;
  users.updateRule = adminRule;
  users.deleteRule = adminRule;
  app.save(users);
});
