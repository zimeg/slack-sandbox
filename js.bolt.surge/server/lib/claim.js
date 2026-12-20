export async function claim(db, team, file, target, automatic = false) {
  const type = automatic ? "route_auto" : "route";
  const rows =
    await db.query`INSERT INTO stamps(team_id,type,amount,reference_id) VALUES (${team},${type},0,${`${file}:${target}`}) ON CONFLICT DO NOTHING RETURNING id`;
  return rows.length === 1;
}
