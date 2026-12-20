# Security notes

- `.env` and `.env.local` are in `.gitignore`. Always run `git status` before committing and confirm neither appears.
- If a secret is ever committed, treat it as leaked: rotate the database password or API key immediately. Deleting the file in a later commit does not remove it from Git history.
- SQL uses bound parameters everywhere. Never build SQL by concatenating user input.
- The Supabase dashboard may show "RLS disabled" warnings. The backend connects directly with the database password rather than through Supabase's public API, so this is acceptable for development. Review it (and consider enabling Row Level Security) before deploying.
- Free-tier AI APIs may use submitted text to improve their products. Do not send private citizen data through them. Review this before the citizen reporting feature goes live.
- The OpenStreetMap tile server is for light development use only. Switch to a proper tile provider before public deployment.
- Admin routes (planned) must be protected by authentication before any real use.

