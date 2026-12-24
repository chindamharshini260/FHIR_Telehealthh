console.log(
  "The PG -> SQLite migration script is deprecated because the active database is now Supabase PostgreSQL."
);
console.log(
  "To migrate an existing SQLite database into Supabase PostgreSQL, run: npm run migrate:sqlite-to-supabase"
);
process.exit(1);
