# Security notes

- `.env` and `.env.local` are in `.gitignore`. Always run `git status` before committing and confirm neither appears.
- If a secret is ever committed, treat it as leaked: rotate the database password or API key immediately. Deleting the file in a later commit does not remove it from Git history.
- SQL uses bound parameters everywhere. Never build SQL by concatenating user input.
- The Supabase dashboard may show "RLS disabled" warnings. The backend connects directly with the database password rather than through Supabase's public API, and the project's API keys are not used or published anywhere, so the tables are not reachable that way. Enable Row Level Security before ever using a Supabase key in the website.
- Free-tier AI APIs may use submitted text to improve their products. Do not send private citizen data through them. Review this before the citizen reporting feature goes live.
- The endpoints that call Gemini are public, so the deployed API limits them per visitor and per day (see [Deployment](deployment.md#limits-on-ai-usage)).
- The OpenStreetMap tile server allows light public use with visible attribution, but gives no guarantee and may block heavy traffic ([policy](https://operations.osmfoundation.org/policies/tiles/)). Switch to a proper tile provider before promoting the site widely.
- Admin routes (planned) must be protected by authentication before any real use.

