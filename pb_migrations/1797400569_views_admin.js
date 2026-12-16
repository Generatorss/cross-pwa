/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const views = [
    {
      name: "pairs_view",
      query: `
        SELECT
          p.id AS id,
          COALESCE(p.label, 'pair ' || CAST(p.pair_number AS TEXT)) AS pair_label,
          p.pair_number AS pair_number,
          p.cable_connected AS cable_connected,
          pl.number AS plint_number,
          b.number AS box_number,
          r.name AS rack_name,
          c.name AS cabinet_name,
          o.name AS object_name,
          l.name AS line_name,
          p.updated AS updated
        FROM pairs p
        LEFT JOIN plints pl ON pl.id = p.plint
        LEFT JOIN boxes b ON b.id = pl.box
        LEFT JOIN racks r ON r.id = b.rack
        LEFT JOIN cabinets c ON c.id = r.cabinet
        LEFT JOIN objects o ON o.id = c.object
        LEFT JOIN lines l ON l.id = p.line
      `.trim(),
    },
    {
      name: "cores_view",
      query: `
        SELECT
          co.id AS id,
          co.core_number AS core_number,
          cb.name AS cable_name,
          fp.label AS from_pair_label,
          fpl.number AS from_plint,
          fbx.number AS from_box,
          fr.name AS from_rack,
          fc.name AS from_cabinet,
          fo.name AS from_object,
          tp.label AS to_pair_label,
          tpl.number AS to_plint,
          tbx.number AS to_box,
          tr.name AS to_rack,
          tc.name AS to_cabinet,
          t_obj.name AS to_object,
          co.updated AS updated
        FROM cores co
        LEFT JOIN cables cb ON cb.id = co.cable
        LEFT JOIN pairs fp ON fp.id = co.from_pair
        LEFT JOIN plints fpl ON fpl.id = fp.plint
        LEFT JOIN boxes fbx ON fbx.id = fpl.box
        LEFT JOIN racks fr ON fr.id = fbx.rack
        LEFT JOIN cabinets fc ON fc.id = fr.cabinet
        LEFT JOIN objects fo ON fo.id = fc.object
        LEFT JOIN pairs tp ON tp.id = co.to_pair
        LEFT JOIN plints tpl ON tpl.id = tp.plint
        LEFT JOIN boxes tbx ON tbx.id = tpl.box
        LEFT JOIN racks tr ON tr.id = tbx.rack
        LEFT JOIN cabinets tc ON tc.id = tr.cabinet
        LEFT JOIN objects t_obj ON t_obj.id = tc.object
      `.trim(),
    },
    {
      name: "cross_connections_view",
      query: `
        SELECT
          cc.id AS id,
          cc.wire AS wire,
          fp.label AS from_pair_label,
          fpl.number AS from_plint,
          fbx.number AS from_box,
          fr.name AS from_rack,
          fc.name AS from_cabinet,
          fo.name AS from_object,
          tp.label AS to_pair_label,
          tpl.number AS to_plint,
          tbx.number AS to_box,
          tr.name AS to_rack,
          tc.name AS to_cabinet,
          t_obj.name AS to_object,
          cb.name AS to_cable_name,
          l.name AS line_name_text,
          ft.name AS fault_name,
          cc.note AS note,
          cc.updated AS updated
        FROM cross_connections cc
        LEFT JOIN pairs fp ON fp.id = cc.from_pair
        LEFT JOIN plints fpl ON fpl.id = fp.plint
        LEFT JOIN boxes fbx ON fbx.id = fpl.box
        LEFT JOIN racks fr ON fr.id = fbx.rack
        LEFT JOIN cabinets fc ON fc.id = fr.cabinet
        LEFT JOIN objects fo ON fo.id = fc.object
        LEFT JOIN pairs tp ON tp.id = cc.to_pair
        LEFT JOIN plints tpl ON tpl.id = tp.plint
        LEFT JOIN boxes tbx ON tbx.id = tpl.box
        LEFT JOIN racks tr ON tr.id = tbx.rack
        LEFT JOIN cabinets tc ON tc.id = tr.cabinet
        LEFT JOIN objects t_obj ON t_obj.id = tc.object
        LEFT JOIN cables cb ON cb.id = cc.to_cable
        LEFT JOIN lines l ON l.id = cc.line_name
        LEFT JOIN fault_types ft ON ft.id = cc.fault
      `.trim(),
    },
  ];

  for (const v of views) {
    try {
      const existing = app.findCollectionByNameOrId(v.name);
      if (existing) app.delete(existing);
    } catch (_) { /* not exists */ }

    const collection = new Collection({
      name: v.name,
      type: "view",
      viewQuery: v.query,
      listRule: null,
      viewRule: null,
    });
    app.save(collection);
  }
}, (app) => {
  for (const name of ["pairs_view", "cores_view", "cross_connections_view"]) {
    try {
      const existing = app.findCollectionByNameOrId(name);
      if (existing) app.delete(existing);
    } catch (_) {}
  }
});
