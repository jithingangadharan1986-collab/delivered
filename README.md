# Delivered

*Consider it delivered.* An autonomous shipment planning and logistics marketplace, built
for the Open Agentic Web Challenge.

A shipper says what they need moved. Delivered's agent asks independent transport
companies' own agents, each on its own website, then works out plans: one truck, a split
load or a later date. It books only when the shipper approves.

## Try it live

| Website | Address |
| --- | --- |
| **Delivered, the marketplace. Start here** | https://delivered-jithin.netlify.app |
| Southline Surface, shared trucks | https://southline-jithin.netlify.app |
| Quickaxle Express, direct vans | https://quickaxle-jithin.netlify.app |

You need no account, payment or AI key. The transport companies are invented. Bookings
are simulated and no truck is sent, so use made-up contact details.

### How to test

1. Open [Delivered](https://delivered-jithin.netlify.app). An example shipment is already
   filled in. Select **Plan my shipment**, enter any name and continue as a guest.
2. Watch the agent ask Southline's and Quickaxle's agents for prices, then compare the plans.
3. Select **Choose plan** on the one you like. Enter a made-up name, two addresses and any
   10-digit mobile number starting with 6 to 9, then select **Share and start booking**.
4. Select **Open** beside the transport company. Its own window opens: check the details and
   select **Confirm booking**. If the plan has a second company, book that part too.
5. In the same browser, open that company's booking desk to see your booking arrive:
   [Southline's desk](https://southline-jithin.netlify.app/desk) or
   [Quickaxle's desk](https://quickaxle-jithin.netlify.app/desk).
6. Back on Delivered, ask to move 200 kg of firecrackers from Chennai to Pune. It refuses,
   and says why.

## Run it on your computer

| Website | Folder | Address when run here |
| --- | --- | --- |
| Delivered, the marketplace | `marketplace-src/` | http://127.0.0.1:8080 |
| Southline Surface, shared trucks | `partner-kit/partners/southline/` | http://localhost:8081 |
| Quickaxle Express, direct vans | `partner-kit/partners/quickaxle/` | http://localhost:8083 |

You need Node.js 22 or newer. In this folder:

    node start.mjs

Open http://127.0.0.1:8080. Use that address, not `localhost:8080`: the partners accept
bookings only from the exact address they know. Add an AI key in "AI model settings". One
key on Delivered covers the partners' agents too. A Claude key uses Sonnet 5.6.
On the live websites visitors need no key: see "Paying for visitors' AI use" below.

## How the agents work together

1. `delivered_planner` reads the request. `cargo_checker` judges goods that are not plainly allowed.
2. The planner asks the partners' agents. Selecting "Plan my shipment" allows every ticked partner at once: the page names them first, and the shipper can leave any out.
3. Partners answer with days, weights and prices from their own rules (`find_options`).
4. `js/planner.js` compares every one-truck and two-truck plan. The agent explains the trade-off.
5. The shipper chooses and types their contact details once, in Delivered. The details go to each
   chosen partner as private context (`sly_data`): no AI model sees them.
6. Each partner opens its own window, where the shipper confirms with one button.

The AI model understands, asks, negotiates and explains. Prices, space, plans and booking
numbers are worked out in code.

## Put it online

The three websites need three web addresses. `sites.live.json` holds them, and each build
puts them where the sites look for each other.

1. Push this folder to a public GitHub repository. `dist/` is built, so leave it out.
2. On Netlify, add three sites from that repository, named as in `sites.live.json`:

| Site | Build command | Publish directory |
| --- | --- | --- |
| The marketplace | `node build-all.mjs` | `dist/marketplace` |
| Southline | `node build-all.mjs` | `dist/southline` |
| Quickaxle | `node build-all.mjs` | `dist/quickaxle` |

Leave the base and package directories empty. To change an address, edit `sites.live.json`:
all three sites then build again. Never commit an API key.

## Paying for visitors' AI use

`helper/ai.mjs` is a small function on the marketplace's Netlify site. The three websites
send their agents' requests to it. It adds the site's Claude key, which never reaches a
browser, and streams the reply back. A visitor who adds their own key uses that instead.

Set these on the marketplace's Netlify site, under Environment variables, then deploy again:

| Name | What it does |
| --- | --- |
| `DELIVERED_CLAUDE_KEY` | The Claude key. Mark it as containing a secret. |
| `DAILY_LIMIT_USD` | Optional. The most to spend in a day on everyone |
| `VISITOR_LIMIT_USD` | Optional. The most to spend in a day on one visitor |

Always set a spending limit in the Claude Console: with neither optional limit set, it is the
only cap on cost. The helper answers only these three
websites, runs only their own agents, and always uses Claude Sonnet 5.6. When a limit is set, it counts
each visitor's use with a scrambled code of their network address, which changes daily. It
does not store messages. If Claude's prices change, correct `PRICE` in the file.

## Accounts and bookings

The websites share one Neon Postgres database, with a separate table for each company:

| Table | Who can read it |
| --- | --- |
| `southline_bookings`, `quickaxle_bookings` | That company's staff only |
| `delivered_bookings`, `shippers` | Each shipper sees only their own |
| `partner_staff`, `staff_requests` | Each person sees only their own row, and the company's owner sees its whole list |

`database/schema.sql` and then `database/staff-access.sql` create the tables and the rules that enforce this. `database/database.json`
holds the database's web addresses, which are not secret. Neon's sign-in service keeps the passwords.
Each website passes `/account-api/` on to it, so the sign-in cookie belongs to that website.

- **Shippers** can continue as a guest, or create an account to see their bookings on any device.
- **Staff** create an account on their company's booking desk. The company's owner then approves them there, under Staff access.
- **Owners** are set in Neon's SQL Editor, after they create an account on the desk:
  `select private.set_owner('person@example.com', 'southline');`
- **Free space** stays the same after a booking, so the demo can be repeated. Staff can change that on the desk.
- **If the database does not answer**, the websites still work and keep bookings in the browser.

On this computer, bookings stay in the browser. To use this in your own copy, create a Neon project with
its sign-in service and Data API on, without default grants. Run `database/schema.sql`, then `database/staff-access.sql`. Put your own
addresses in `database/database.json`, and add your websites to the sign-in service's trusted domains.

## Change something

| To change | Edit |
| --- | --- |
| The marketplace page, planner and agents | `marketplace-src/` |
| A partner's prices, rules, look or wording | `partner-kit/partners/<name>/` |
| What all partners share | `partner-kit/shared/` |
| The helper that pays for AI use | `helper/ai.mjs` |
| Accounts, and who can read which bookings | `database/`, `partner-kit/shared/js/database.js` |

`node start.mjs` builds before it runs, so restart it to see a change. To add a transport
company, copy a folder in `partner-kit/partners/`, change it, and add its address to both
`sites` files and its port to `start.mjs`. Give it a bookings table, rules and rows like the others in
`database/schema.sql`.

## Known limits

- Anyone can create an account, and email addresses are not checked. A forgotten password cannot be reset from the website.
- A booking's price is worked out in the browser. A live company would check it again on its server.
- Southline's lowest price can be read in its public code. A live company would keep it on a server.
- Each half of a split load is booked separately. If the second fails, the first still stands.

`toolkit/` holds the parts of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
that this project is built with, copied from `skills/agentify-website` at commit
`7d00d2bb923b` under the Apache License 2.0. Its optional LangChain runner is left out,
and the build changes the Claude model its settings panel suggests. This project uses the
same license: see `LICENSE`. Fonts:
SIL Open Font License, in each `fonts/OFL.txt`.
