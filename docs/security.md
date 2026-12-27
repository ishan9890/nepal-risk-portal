# Security notes

- `.env` and `.env.local` are in `.gitignore`. Always run `git status` before committing and confirm neither appears.
- If a secret is ever committed, treat it as leaked: rotate the database password or API key immediately. Deleting the file in a later commit does not remove it from Git history.
- SQL uses bound parameters everywhere. Never build SQL by concatenating user input.
- The Supabase dashboard may show "RLS disabled" warnings. The backend connects directly with the database password rather than through Supabase's public API, and the project's API keys are not used or published anywhere, so the tables are not reachable that way. Enable Row Level Security before ever using a Supabase key in the website.
- Free-tier AI APIs may use submitted text to improve their products. Citizen reports are therefore never sent automatically: `REPORT_AI_TRIAGE` is off by default, and when it is on, the admin sends one report at a time after checking it for personal details.
- The endpoints that call Gemini are public, so the deployed API limits them per visitor and per day (see [Deployment](deployment.md#limits-on-ai-usage)).
- The OpenStreetMap tile server allows light public use with visible attribution, but gives no guarantee and may block heavy traffic ([policy](https://operations.osmfoundation.org/policies/tiles/)). Switch to a proper tile provider before promoting the site widely.
- Citizen reports ask for no name or contact, and visitors' addresses are only kept in memory for the hourly limit. The original text and exact pin are visible only to the admin. Delete rejected reports that contain personal details.
- Admin routes need a signed token from `POST /admin/login`. Only a salted scrypt hash of the password is stored, in `ADMIN_PASSWORD_HASH`. Tokens last 8 hours and stay in the browser tab. Changing the password ends every session, which is also the way to sign out a lost device.
- Row Level Security is on for `citizen_reports` without any policy, so Supabase's public API cannot read it. The backend owns the table and is not affected.

