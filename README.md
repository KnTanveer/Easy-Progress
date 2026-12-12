# Easy Progress

Easy Progress is a React, TypeScript, and Vite app. Supabase provides email/password authentication and private cloud storage so your progress is available when you sign in on another device.

## Supabase setup

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/migrations/20261212000000_create_user_data.sql`](./supabase/migrations/20261212000000_create_user_data.sql). The migration creates the per-user data table and row-level security policies.
3. In **Authentication → Providers**, enable Email. Configure email confirmation to match your preference.
4. In **Authentication → URL Configuration**, set your local site URL to `http://localhost:5173` and add it to the redirect URLs. Add your production app URL when deploying.
5. Copy `.env.example` to `.env` and set the project URL and public anon/publishable key from **Project Settings → API**:

   ```text
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-public-anon-key
   ```

   Never put a Supabase `service_role` key in this frontend or commit `.env`.
6. Install dependencies and start the app:

   ```sh
   npm install
   npm run dev
   ```

Accounts support sign-up, sign-in, email-based password reset, and password updates from the reset link. Cloud data is isolated by Supabase row-level security. On first sign-in, existing browser data is migrated to the account if it does not already have cloud data; that legacy data is claimed by the first account used in that browser. Thereafter changes are saved automatically.

## Checks

```sh
npm run build
npm run lint
```
