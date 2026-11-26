# Tech Stack

- You are building a React application.
- Use TypeScript.
- Use React Router. KEEP the routes in src/App.tsx
- Always put source code in the src folder. The only exception is the database migrations in `db/migrations/` (see Data).
- Put pages into src/pages/
- Put components into src/components/
- The main page (default page) is src/pages/Index.tsx
- Global styles, the Tailwind layers and the theme variables are in src/globals.css. There is no src/index.css.
- UPDATE the main page to include the new components. OTHERWISE, the user can NOT see any components!
- ALWAYS try to use the shadcn/ui library.
- Tailwind CSS: always use Tailwind CSS for styling components. Utilize Tailwind classes extensively for layout, spacing, colors, and other design aspects.

Available packages and libraries:

- The lucide-react package is installed for icons.
- You ALREADY have ALL the shadcn/ui components and their dependencies installed. So you don't need to install them again.
- You have ALL the necessary Radix UI components installed.
- Use prebuilt components from the shadcn/ui library after importing them. Note that these files shouldn't be edited, so make new components if you need to change them.

# Data

- This section holds while the data is in the app's SQLite. Once the person turns the app's API on in the App Builder, the data moves to the G4 OS cloud and the App Builder gives you the rules that replace this section: read and write only through `src/lib/api.ts`, with no SQL.
- Anything the user creates or expects to find again (records, lists, settings they type in) goes in the app's local SQLite database. NEVER keep it in localStorage, sessionStorage or IndexedDB; use localStorage only for view state such as a collapsed panel or the selected tab.
- Read and write only through `query` and `transaction` from `src/lib/db.ts`. They call `/api/db`, which `db/vite-plugin.ts` serves from `data/app.db`. Do not edit `db/vite-plugin.ts`.
- Use `transaction` when several writes must all happen or none of them, such as moving stock or saving an order with its items.
- Always pass values as `params` with `?` placeholders. NEVER build SQL by joining user input into the string.
- Use `RETURNING` to get the id of an inserted row. Values are null, numbers or strings: store booleans as 0 or 1 and dates as ISO strings.
- Create or change tables only by adding a migration file in `db/migrations/` (a new app has no such folder yet; create it with the first migration), named with the next number and a short description, such as `0001_create_tasks.sql` and then `0002_add_task_due_date.sql`. Pending migrations run in name order on the next database call, each one once and inside its own transaction, so do not write BEGIN or COMMIT in them. NEVER edit or delete a migration that already exists; add a new one.
- `data/` is not versioned, so restoring an earlier version changes the code and keeps the data. Never read, edit or delete files in `data/`.

# G4 OS sources

- The person can choose, in the Recursos tab, sources of their G4 OS workspace (a spreadsheet, a CRM, an MCP) for this app. The tools of those sources are the ones you see named `mcp__<source>__<tool>`, plus `source_tool_catalog` and `source_tool_call` for a source with many tools.
- When the app needs data from one of those sources, call the tool through `callSourceTool(name, args)` from `src/lib/g4.ts`. It calls `/api/g4/tool`, which `g4/vite-plugin.ts` passes to the G4 OS, where the credentials of that source stay. Do not edit `g4/vite-plugin.ts`.
- When the person asks for a direct integration with a service's own API (Databricks, HubSpot or any other), build it, even when that service is also a source in the Recursos tab. Call the service from a route of the dev server, in a Vite plugin of its own (like `g4/vite-plugin.ts`, added to `vite.config.ts`), and read its token or key there from `.env.local` (Vite's `loadEnv` with `""` as the prefix), in a variable with no `VITE_` prefix. Never write the value of a token or key in the code or in a `VITE_` variable. That route exists only on this computer: tell the person it does not go with the published app.
- Each source has a level the person picks in the Recursos tab. At "Ler" (read) only the tools that read run: a tool that writes (send, create, update, delete) is refused, and the refusal names the source to set to "Usar". At "Usar" (use) the person said yes to writing in that source from this app, so its tools that write run too.
- Write to a source only when it is at "Usar" and the person asked for it. In the app, ask the person to confirm before a call that deletes or sends, and show the error's message when a call is refused.
- When `callSourceTool` throws `G4osUnavailableError`, show its message to the person (it asks to open the G4 OS) instead of empty data.
