export async function claim(db, team, file, target, user) {
  const rows = await db.query`
    INSERT INTO stamps (team_id, user_id, type, amount, reference_id)
    VALUES (${team}, ${user}, 'forwarded', 0, ${`${file}:${target}`})
    ON CONFLICT DO NOTHING RETURNING id
  `;
  return rows.length === 1;
}
